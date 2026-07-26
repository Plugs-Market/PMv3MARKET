import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { decryptAES } from "../_shared/aes.ts";

async function safeDecrypt(v: string | null | undefined): Promise<string | null> {
  if (!v) return v ?? null;
  try { return await decryptAES(v); } catch { return v; }
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function resolveSession(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const h1 = await hashSessionToken(token);
  const h2 = await legacySessionTokenHash(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [h1, h2])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade, points_balance")
    .eq("id", session.user_id)
    .maybeSingle();
  return user || null;
}

async function listGifts(supabase: ReturnType<typeof createClient>) {
  const { data: items } = await supabase
    .from("gift_items")
    .select("id, product_id, variant_id, points_cost, sort_order, is_active, created_at")
    .order("points_cost", { ascending: true });

  const list = items || [];
  const productIds = [...new Set(list.map((g) => g.product_id))];
  const variantIds = [...new Set(list.map((g) => g.variant_id).filter(Boolean))] as string[];

  const [prodsRes, varsRes] = await Promise.all([
    productIds.length
      ? supabase
          .from("products")
          .select("id, name, description, price, image_url, image_urls, is_active")
          .in("id", productIds)
      : Promise.resolve({ data: [] }),
    variantIds.length
      ? supabase
          .from("product_variants")
          .select("id, label, price, promo_price")
          .in("id", variantIds)
      : Promise.resolve({ data: [] }),
  ]);

  const prodMap = new Map((prodsRes.data || []).map((p: any) => [p.id, p]));
  const varMap = new Map((varsRes.data || []).map((v: any) => [v.id, v]));

  return await Promise.all(list.map(async (g) => {
    const p: any = prodMap.get(g.product_id) || null;
    const v: any = g.variant_id ? varMap.get(g.variant_id) || null : null;
    return {
      id: g.id,
      product_id: g.product_id,
      variant_id: g.variant_id,
      points_cost: g.points_cost,
      sort_order: g.sort_order,
      is_active: g.is_active,
      product: p
        ? {
            id: p.id,
            name: await safeDecrypt(p.name),
            description: await safeDecrypt(p.description),
            price: Number(p.price),
            image_url: p.image_url || (Array.isArray(p.image_urls) ? p.image_urls[0] : null),
            is_active: p.is_active,
          }
        : null,
      variant: v ? { id: v.id, label: v.label, price: Number(v.price), promo_price: v.promo_price != null ? Number(v.promo_price) : null } : null,
    };
  }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json().catch(() => ({}));
    const action = body.action as string;
    const session_token = body.session_token as string | null;

    // Public list (visible only — active and product active)
    if (action === "public_list") {
      const all = await listGifts(supabase);
      const visible = all.filter((g) => g.is_active && g.product && g.product.is_active);
      return json({ success: true, gifts: visible });
    }

    const user = await resolveSession(supabase, session_token || null);
    if (!user) return json({ success: false, error: "Non authentifié" }, 401);

    // List pending (unclaimed) points rewards for the current user.
    if (action === "rewards_pending") {
      const { data: pend } = await supabase
        .from("points_rewards_pending")
        .select("id, rule_key, points, created_at, reference")
        .eq("user_id", user.id)
        .is("claimed_at", null)
        .order("created_at", { ascending: true });
      const keys = [...new Set((pend || []).map((p: any) => p.rule_key))];
      const { data: cfgs } = keys.length
        ? await supabase.from("points_rewards_config").select("rule_key, label").in("rule_key", keys)
        : { data: [] };
      const labels = new Map((cfgs || []).map((c: any) => [c.rule_key, c.label]));
      return json({
        success: true,
        rewards: (pend || []).map((p: any) => ({
          ...p,
          label: labels.get(p.rule_key) || p.rule_key,
          order_id: typeof p.reference === "string" && p.reference.startsWith("order:")
            ? p.reference.slice(6)
            : null,
        })),
      });
    }

    // Claim a single pending reward → credit points to the user.
    // SECURITY: do the CAS (claimed_at NULL → now()) FIRST and check the
    // returned rows. Only then credit the balance. Prevents two parallel
    // claim requests from each crediting the points before the marker lands.
    if (action === "rewards_claim") {
      const reward_id = String(body.reward_id || "");
      if (!reward_id) return json({ success: false, error: "reward_id requis" }, 400);

      // Atomic claim: only one concurrent request can flip claimed_at from NULL.
      const { data: claimed, error: claimErr } = await supabase
        .from("points_rewards_pending")
        .update({ claimed_at: new Date().toISOString() })
        .eq("id", reward_id)
        .eq("user_id", user.id)
        .is("claimed_at", null)
        .select("id, points");
      if (claimErr) return json({ success: false, error: claimErr.message }, 500);
      if (!claimed || claimed.length === 0) {
        return json({ success: false, error: "Récompense introuvable ou déjà récupérée" }, 400);
      }
      const points = Number(claimed[0].points) || 0;
      if (points <= 0) {
        return json({ success: true, new_points_balance: user.points_balance ?? 0, claimed_points: 0 });
      }

      // Credit via optimistic CAS loop to avoid lost updates.
      let newBalance = 0;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const { data: u2 } = await supabase
          .from("app_users")
          .select("points_balance")
          .eq("id", user.id)
          .maybeSingle();
        const current = Number(u2?.points_balance ?? 0);
        newBalance = current + points;
        const { data: upRows, error: upErr } = await supabase
          .from("app_users")
          .update({ points_balance: newBalance })
          .eq("id", user.id)
          .eq("points_balance", current)
          .select("id");
        if (upErr) {
          await supabase.from("points_rewards_pending").update({ claimed_at: null }).eq("id", reward_id);
          return json({ success: false, error: upErr.message }, 500);
        }
        if (upRows && upRows.length > 0) {
          return json({ success: true, new_points_balance: newBalance, claimed_points: points });
        }
      }
      // CAS exhausted → rollback the claim marker so the user can retry.
      await supabase.from("points_rewards_pending").update({ claimed_at: null }).eq("id", reward_id);
      return json({ success: false, error: "Conflit de mise à jour, réessayez" }, 409);
    }

    // Full points history for the current user (earnings + spendings).
    if (action === "points_history") {
      const [earnRes, spendRes, cfgRes] = await Promise.all([
        supabase
          .from("points_rewards_pending")
          .select("id, rule_key, points, created_at, claimed_at, reference")
          .eq("user_id", user.id)
          .not("claimed_at", "is", null)
          .order("claimed_at", { ascending: false })
          .limit(200),
        supabase
          .from("gift_redemptions")
          .select("id, product_name, variant_label, points_spent, status, created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(200),
        supabase.from("points_rewards_config").select("rule_key, label"),
      ]);
      const labels = new Map((cfgRes.data || []).map((c: any) => [c.rule_key, c.label]));
      const earn = (earnRes.data || []).map((r: any) => ({
        kind: "earn" as const,
        id: r.id,
        date: r.claimed_at || r.created_at,
        points: Number(r.points) || 0,
        label: labels.get(r.rule_key) || r.rule_key,
        rule_key: r.rule_key,
        reference: r.reference || null,
      }));
      const spend = await Promise.all((spendRes.data || []).map(async (r: any) => ({
        kind: "spend" as const,
        id: r.id,
        date: r.created_at,
        points: -(Number(r.points_spent) || 0),
        label: await safeDecrypt(r.product_name) || "Cadeau",
        variant_label: r.variant_label || null,
        status: r.status,
      })));
      const items = [...earn, ...spend].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      return json({ success: true, items, balance: user.points_balance ?? 0 });
    }


    // List the current user's pending (not yet picked up) gift redemptions.
    if (action === "my_redemptions") {
      const { data: reds } = await supabase
        .from("gift_redemptions")
        .select("id, gift_item_id, product_id, variant_id, product_name, variant_label, points_spent, status, claimed_at, created_at")
        .eq("user_id", user.id)
        .eq("status", "pending")
        .is("claimed_at", null)
        .order("created_at", { ascending: false });
      const list = await Promise.all((reds || []).map(async (r: any) => ({
        ...r,
        product_name: await safeDecrypt(r.product_name),
      })));
      return json({ success: true, redemptions: list });
    }

    // Claim a pending redemption by adding the gift line to the cart for FREE.
    if (action === "claim_to_cart") {
      const redemption_id = String(body.redemption_id || "");
      if (!redemption_id) return json({ success: false, error: "redemption_id requis" }, 400);
      const { data: red } = await supabase
        .from("gift_redemptions")
        .select("id, user_id, product_id, variant_id, status, claimed_at")
        .eq("id", redemption_id)
        .maybeSingle();
      if (!red || red.user_id !== user.id) return json({ success: false, error: "Cadeau introuvable" }, 404);
      if (red.status !== "pending" || red.claimed_at) {
        return json({ success: false, error: "Ce cadeau a déjà été récupéré" }, 400);
      }
      // Idempotent: if a cart line already exists, return success.
      const { data: existing } = await supabase
        .from("cart_items")
        .select("id")
        .eq("gift_redemption_id", redemption_id)
        .maybeSingle();
      if (existing) return json({ success: true, already: true });

      // Choose a default selected_product_type based on product capabilities.
      const { data: prod } = await supabase
        .from("products")
        .select("product_type")
        .eq("id", red.product_id)
        .maybeSingle();
      const types = (prod?.product_type || "").split(",").map((t: string) => t.trim()).filter(Boolean);
      // Priorité: SERVICES > ENVOIE POSTAL > MEET-UP > LIVRAISON (le meet-up est le dernier recours).
      const preferred = ["SERVICES", "ENVOIE POSTAL", "MEET-UP", "LIVRAISON"].find((t) => types.includes(t)) || types[0] || null;

      let variantLabelEnc: string | null = null;
      if (red.variant_id) {
        const { data: v } = await supabase
          .from("product_variants").select("label").eq("id", red.variant_id).maybeSingle();
        variantLabelEnc = v?.label ?? null;
      }
      const { error } = await supabase.from("cart_items").insert({
        user_id: user.id,
        product_id: red.product_id,
        variant_id: red.variant_id,
        variant_label: variantLabelEnc,
        quantity: 1,
        price: 0,
        selected_product_type: preferred,
        gift_redemption_id: redemption_id,
      });
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    // Claim by creating an internal 0€ order + a support ticket so the team handles it.
    if (action === "claim_via_ticket") {
      const redemption_id = String(body.redemption_id || "");
      if (!redemption_id) return json({ success: false, error: "redemption_id requis" }, 400);
      const { data: red } = await supabase
        .from("gift_redemptions")
        .select("id, user_id, product_id, variant_id, product_name, variant_label, points_spent, status, claimed_at")
        .eq("id", redemption_id)
        .maybeSingle();
      if (!red || red.user_id !== user.id) return json({ success: false, error: "Cadeau introuvable" }, 404);
      if (red.status !== "pending" || red.claimed_at) {
        return json({ success: false, error: "Ce cadeau a déjà été récupéré" }, 400);
      }

      const productName = (await safeDecrypt(red.product_name)) || "Cadeau";
      const variantLabel = red.variant_label || null;

      const { data: order, error: oErr } = await supabase
        .from("orders")
        .insert({ user_id: user.id, total: 0, status: "en_attente", payment_method: "gift" })
        .select("id")
        .single();
      if (oErr) return json({ success: false, error: oErr.message }, 500);

      const { error: oiErr } = await supabase.from("order_items").insert({
        order_id: order.id,
        product_id: red.product_id,
        product_name: productName,
        variant_label: variantLabel,
        quantity: 1,
        price: 0,
      });
      if (oiErr) return json({ success: false, error: oiErr.message }, 500);

      const { data: ticket, error: tErr } = await supabase
        .from("support_tickets")
        .insert({ order_id: order.id, user_id: user.id })
        .select("id")
        .single();
      if (tErr) return json({ success: false, error: tErr.message }, 500);

      const { encryptAES } = await import("../_shared/aes.ts");
      const systemMsg = `🎁 Récupération d'un cadeau\n\nProduit : ${productName}${variantLabel ? `\nVariante : ${variantLabel}` : ""}\nPoints dépensés : ${red.points_spent} pts\n\nL'équipe va te livrer ton cadeau via ce chat.`;
      const encrypted = await encryptAES(systemMsg);
      await supabase.from("ticket_messages").insert({
        ticket_id: ticket.id,
        sender_id: user.id,
        sender_type: "admin",
        encrypted_content: encrypted,
      });

      await supabase
        .from("gift_redemptions")
        .update({ status: "claimed", claimed_at: new Date().toISOString() })
        .eq("id", redemption_id);

      try {
        const { notifyAdmin } = await import("../_shared/notify-admin.ts");
        await notifyAdmin(supabase, "gift_redeemed", {
          username: user.username,
          product: productName,
          variant: variantLabel || "",
          points: red.points_spent,
        });
      } catch { /* ignore */ }

      return json({ success: true, ticket_id: ticket.id, order_id: order.id });
    }


    // Redeem (any authenticated user)
    if (action === "redeem") {
      const gift_item_id = String(body.gift_item_id || "");
      if (!gift_item_id) return json({ success: false, error: "gift_item_id requis" }, 400);

      const { data: gift } = await supabase
        .from("gift_items")
        .select("id, product_id, variant_id, points_cost, is_active")
        .eq("id", gift_item_id)
        .maybeSingle();
      if (!gift || !gift.is_active) return json({ success: false, error: "Cadeau indisponible" }, 404);

      // refresh user balance
      const { data: u2 } = await supabase
        .from("app_users")
        .select("points_balance, username")
        .eq("id", user.id)
        .maybeSingle();
      const balance = u2?.points_balance ?? 0;
      if (balance < gift.points_cost) return json({ success: false, error: "Solde de points insuffisant" }, 400);

      const [{ data: prod }, varRes] = await Promise.all([
        supabase.from("products").select("name").eq("id", gift.product_id).maybeSingle(),
        gift.variant_id
          ? supabase.from("product_variants").select("label").eq("id", gift.variant_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      const productName = await safeDecrypt(prod?.name);
      const variantLabel = (varRes as any)?.data?.label || null;

      const newBalance = balance - gift.points_cost;
      // CAS: only debit if the balance is still exactly what we read.
      // Prevents two parallel redeem requests from spending the same balance twice.
      const { data: upRows, error: upErr } = await supabase
        .from("app_users")
        .update({ points_balance: newBalance })
        .eq("id", user.id)
        .eq("points_balance", balance)
        .select("id");
      if (upErr) return json({ success: false, error: upErr.message }, 500);
      if (!upRows || upRows.length === 0) {
        return json({ success: false, error: "Solde modifié entre temps, réessayez" }, 409);
      }

      const { data: redemption, error: rErr } = await supabase
        .from("gift_redemptions")
        .insert({
          user_id: user.id,
          gift_item_id: gift.id,
          product_id: gift.product_id,
          variant_id: gift.variant_id,
          product_name: productName,
          variant_label: variantLabel,
          points_spent: gift.points_cost,
          status: "pending",
        })
        .select()
        .single();
      if (rErr) {
        // rollback
        await supabase.from("app_users").update({ points_balance: balance }).eq("id", user.id);
        return json({ success: false, error: rErr.message }, 500);
      }

      // notify admin (best-effort)
      try {
        const { notifyAdmin } = await import("../_shared/notify-admin.ts");
        await notifyAdmin(supabase, "gift_redeemed", {
          username: u2?.username || user.username,
          product: productName || "",
          variant: variantLabel || "",
          points: gift.points_cost,
        });
      } catch { /* ignore */ }

      return json({ success: true, redemption, new_points_balance: newBalance });
    }

    // Admin actions
    if (user.grade !== "Admin") return json({ success: false, error: "Forbidden" }, 403);

    if (action === "admin_list") {
      const gifts = await listGifts(supabase);
      return json({ success: true, gifts });
    }

    if (action === "admin_search_products") {
      const q = String(body.query || "").trim().toLowerCase();
      const { data: prods } = await supabase
        .from("products")
        .select("id, name, image_url, image_urls, price")
        .order("sort_order");
      const decryptedProds = await Promise.all((prods || []).map(async (p: any) => ({
        id: p.id,
        name: await safeDecrypt(p.name) || "",
        image_url: p.image_url || (Array.isArray(p.image_urls) ? p.image_urls[0] : null),
        price: Number(p.price),
      })));
      const filtered = q
        ? decryptedProds.filter((p) => p.name.toLowerCase().includes(q))
        : decryptedProds;
      const limited = filtered.slice(0, 30);
      const ids = limited.map((p) => p.id);
      const { data: variants } = ids.length
        ? await supabase
            .from("product_variants")
            .select("id, product_id, label, price, promo_price, sort_order")
            .in("product_id", ids)
            .order("sort_order")
        : { data: [] };
      const byProd = new Map<string, any[]>();
      for (const v of variants || []) {
        const arr = byProd.get(v.product_id) || [];
        arr.push(v);
        byProd.set(v.product_id, arr);
      }
      const results = limited.map((p) => ({ ...p, variants: byProd.get(p.id) || [] }));
      return json({ success: true, products: results });
    }


    if (action === "admin_upsert") {
      const id = body.id ? String(body.id) : null;
      const product_id = String(body.product_id || "");
      const variant_id = body.variant_id ? String(body.variant_id) : null;
      const points_cost = Number(body.points_cost);
      const sort_order = Number(body.sort_order ?? 0);
      const is_active = body.is_active !== false;
      if (!product_id || !Number.isFinite(points_cost) || points_cost < 0) {
        return json({ success: false, error: "Champs invalides" }, 400);
      }
      if (id) {
        const { error } = await supabase
          .from("gift_items")
          .update({ product_id, variant_id, points_cost, sort_order, is_active })
          .eq("id", id);
        if (error) return json({ success: false, error: error.message }, 500);
      } else {
        const { error } = await supabase
          .from("gift_items")
          .insert({ product_id, variant_id, points_cost, sort_order, is_active });
        if (error) return json({ success: false, error: error.message }, 500);
      }
      return json({ success: true });
    }

    if (action === "admin_delete") {
      const id = String(body.id || "");
      if (!id) return json({ success: false, error: "id requis" }, 400);
      const { error } = await supabase.from("gift_items").delete().eq("id", id);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "admin_list_redemptions") {
      const { data } = await supabase
        .from("gift_redemptions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      return json({ success: true, redemptions: data || [] });
    }

    if (action === "admin_update_redemption") {
      const id = String(body.id || "");
      const status = String(body.status || "");
      const admin_note = body.admin_note != null ? String(body.admin_note) : null;
      if (!id) return json({ success: false, error: "id requis" }, 400);
      const { error } = await supabase
        .from("gift_redemptions")
        .update({ status, admin_note })
        .eq("id", id);
      if (error) return json({ success: false, error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "admin_rewards_config_list") {
      const { data } = await supabase
        .from("points_rewards_config")
        .select("rule_key, label, points, enabled, tiers, updated_at")
        .order("rule_key");
      return json({ success: true, rules: data || [] });
    }

    if (action === "admin_rewards_config_update") {
      const rules = Array.isArray(body.rules) ? body.rules : null;
      if (!rules) return json({ success: false, error: "rules requis" }, 400);
      for (const r of rules) {
        const rule_key = String(r.rule_key || "");
        const points = Number(r.points);
        const enabled = r.enabled !== false;
        if (!rule_key || !Number.isFinite(points) || points < 0) continue;
        // Sanitize tiers: array of { min_total: number>=0, points: int>=0 }, sorted asc, no dupes
        let tiers: { min_total: number; points: number }[] = [];
        if (Array.isArray(r.tiers)) {
          const seen = new Set<number>();
          for (const t of r.tiers) {
            const min_total = Number(t?.min_total);
            const pts = Number(t?.points);
            if (!Number.isFinite(min_total) || min_total < 0) continue;
            if (!Number.isFinite(pts) || pts < 0) continue;
            if (seen.has(min_total)) continue;
            seen.add(min_total);
            tiers.push({ min_total, points: Math.round(pts) });
          }
          tiers.sort((a, b) => a.min_total - b.min_total);
        }
        await supabase
          .from("points_rewards_config")
          .update({ points: Math.round(points), enabled, tiers })
          .eq("rule_key", rule_key);
      }
      return json({ success: true });
    }

    return json({ success: false, error: "Action inconnue" }, 400);

  } catch (e: any) {
    console.error("[gifts] error", e);
    return json({ success: false, error: e?.message || "Erreur serveur" }, 500);
  }
});
