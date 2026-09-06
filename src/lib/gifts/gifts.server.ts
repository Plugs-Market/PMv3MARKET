/**
 * Cadeaux & points (TanStack Start) — port fidèle de l'edge function `gifts`.
 * Toutes les actions passent par le client service-role et valident la session.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { decryptAES, encryptAES } from "@/lib/crypto/aes.server";
import { notifyAdmin } from "@/lib/server/notify-admin.server";

type Body = Record<string, any>;

async function safeDecrypt(v: string | null | undefined): Promise<string | null> {
  if (!v) return v ?? null;
  try {
    return await decryptAES(v);
  } catch {
    return v;
  }
}

function fail(message: string): never {
  throw new Error(message);
}

async function resolveGiftUser(token: string | null) {
  if (!token) return null;
  const db = supabaseAdmin as any;
  const [h1, h2] = [await hashSessionToken(token), await legacySessionTokenHash(token)];
  const { data: session } = await db
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [h1, h2])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await db
    .from("app_users")
    .select("id, username, grade, points_balance")
    .eq("id", session.user_id)
    .maybeSingle();
  return (user as any) || null;
}

async function listGifts() {
  const db = supabaseAdmin as any;
  const { data: items } = await db
    .from("gift_items")
    .select("id, product_id, variant_id, points_cost, sort_order, is_active, created_at")
    .order("points_cost", { ascending: true });

  const list = (items || []) as any[];
  const productIds = [...new Set(list.map((g) => g.product_id))];
  const variantIds = [...new Set(list.map((g) => g.variant_id).filter(Boolean))] as string[];

  const [prodsRes, varsRes] = await Promise.all([
    productIds.length
      ? db.from("products").select("id, name, description, price, image_url, image_urls, is_active").in("id", productIds)
      : Promise.resolve({ data: [] }),
    variantIds.length
      ? db.from("product_variants").select("id, label, price, promo_price").in("id", variantIds)
      : Promise.resolve({ data: [] }),
  ]);

  const prodMap = new Map(((prodsRes as any).data || []).map((p: any) => [p.id, p]));
  const varMap = new Map(((varsRes as any).data || []).map((v: any) => [v.id, v]));

  return Promise.all(
    list.map(async (g) => {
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
        variant: v
          ? { id: v.id, label: v.label, price: Number(v.price), promo_price: v.promo_price != null ? Number(v.promo_price) : null }
          : null,
      };
    }),
  );
}

export async function handleGiftsAction(body: Body): Promise<any> {
  const db = supabaseAdmin as any;
  const action = String(body.action || "");
  const token = (body.session_token as string | null) || null;

  if (action === "public_list") {
    const all = await listGifts();
    return { success: true, gifts: all.filter((g) => g.is_active && g.product && g.product.is_active) };
  }

  const user = await resolveGiftUser(token);
  if (!user) fail("Non authentifié");

  if (action === "rewards_pending") {
    const { data: pend } = await db
      .from("points_rewards_pending")
      .select("id, rule_key, points, created_at, reference")
      .eq("user_id", user.id)
      .is("claimed_at", null)
      .order("created_at", { ascending: true });
    const keys = [...new Set((pend || []).map((p: any) => p.rule_key))];
    const { data: cfgs } = keys.length
      ? await db.from("points_rewards_config").select("rule_key, label").in("rule_key", keys)
      : { data: [] };
    const labels = new Map(((cfgs || []) as any[]).map((c: any) => [c.rule_key, c.label]));
    return {
      success: true,
      rewards: ((pend || []) as any[]).map((p: any) => ({
        ...p,
        label: labels.get(p.rule_key) || p.rule_key,
        order_id: typeof p.reference === "string" && p.reference.startsWith("order:") ? p.reference.slice(6) : null,
      })),
    };
  }

  if (action === "rewards_claim") {
    const reward_id = String(body.reward_id || "");
    if (!reward_id) fail("reward_id requis");
    const { data: claimed, error: claimErr } = await db
      .from("points_rewards_pending")
      .update({ claimed_at: new Date().toISOString() })
      .eq("id", reward_id)
      .eq("user_id", user.id)
      .is("claimed_at", null)
      .select("id, points");
    if (claimErr) fail(claimErr.message);
    if (!claimed || claimed.length === 0) fail("Récompense introuvable ou déjà récupérée");
    const points = Number(claimed[0].points) || 0;
    if (points <= 0) return { success: true, new_points_balance: user.points_balance ?? 0, claimed_points: 0 };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { data: u2 } = await db.from("app_users").select("points_balance").eq("id", user.id).maybeSingle();
      const current = Number(u2?.points_balance ?? 0);
      const newBalance = current + points;
      const { data: upRows, error: upErr } = await db
        .from("app_users")
        .update({ points_balance: newBalance })
        .eq("id", user.id)
        .eq("points_balance", current)
        .select("id");
      if (upErr) {
        await db.from("points_rewards_pending").update({ claimed_at: null }).eq("id", reward_id);
        fail(upErr.message);
      }
      if (upRows && upRows.length > 0) {
        return { success: true, new_points_balance: newBalance, claimed_points: points };
      }
    }
    await db.from("points_rewards_pending").update({ claimed_at: null }).eq("id", reward_id);
    fail("Conflit de mise à jour, réessayez");
  }

  if (action === "points_history") {
    const [earnRes, spendRes, cfgRes] = await Promise.all([
      db
        .from("points_rewards_pending")
        .select("id, rule_key, points, created_at, claimed_at, reference")
        .eq("user_id", user.id)
        .not("claimed_at", "is", null)
        .order("claimed_at", { ascending: false })
        .limit(200),
      db
        .from("gift_redemptions")
        .select("id, product_name, variant_label, points_spent, status, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(200),
      db.from("points_rewards_config").select("rule_key, label"),
    ]);
    const { data: lotteryRows } = await db
      .from("lottery_tickets")
      .select("id, giveaway_id, tickets, points_spent, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(200);
    const giveawayIds = [...new Set(((lotteryRows || []) as any[]).map((r: any) => r.giveaway_id))];
    const { data: giveawayRows } = giveawayIds.length
      ? await db.from("lottery_giveaways").select("id, title").in("id", giveawayIds)
      : { data: [] as any[] };
    const giveawayTitles = new Map(((giveawayRows || []) as any[]).map((g: any) => [g.id, g.title]));
    const lotterySpend = ((lotteryRows || []) as any[]).map((r: any) => ({
      kind: "spend" as const,
      id: r.id,
      date: r.created_at,
      points: -(Number(r.points_spent) || 0),
      label: `Loterie — ${giveawayTitles.get(r.giveaway_id) || "concours"}`,
      variant_label: `${Number(r.tickets) || 0} ticket(s)`,
      status: "spent",
    }));
    const labels = new Map(((cfgRes as any).data || []).map((c: any) => [c.rule_key, c.label]));
    const earn = (((earnRes as any).data || []) as any[]).map((r: any) => ({
      kind: "earn" as const,
      id: r.id,
      date: r.claimed_at || r.created_at,
      points: Number(r.points) || 0,
      label: labels.get(r.rule_key) || r.rule_key,
      rule_key: r.rule_key,
      reference: r.reference || null,
    }));
    const spend = await Promise.all(
      (((spendRes as any).data || []) as any[]).map(async (r: any) => ({
        kind: "spend" as const,
        id: r.id,
        date: r.created_at,
        points: -(Number(r.points_spent) || 0),
        label: (await safeDecrypt(r.product_name)) || "Cadeau",
        variant_label: r.variant_label || null,
        status: r.status,
      })),
    );
    const items = [...earn, ...spend, ...lotterySpend].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return { success: true, items, balance: user.points_balance ?? 0 };
  }

  if (action === "my_redemptions") {
    const { data: reds } = await db
      .from("gift_redemptions")
      .select("id, gift_item_id, product_id, variant_id, product_name, variant_label, points_spent, status, claimed_at, created_at")
      .eq("user_id", user.id)
      .eq("status", "pending")
      .is("claimed_at", null)
      .order("created_at", { ascending: false });
    const list = await Promise.all(
      ((reds || []) as any[]).map(async (r: any) => ({ ...r, product_name: await safeDecrypt(r.product_name) })),
    );
    return { success: true, redemptions: list };
  }

  if (action === "claim_to_cart") {
    const redemption_id = String(body.redemption_id || "");
    if (!redemption_id) fail("redemption_id requis");
    const { data: red } = await db
      .from("gift_redemptions")
      .select("id, user_id, product_id, variant_id, status, claimed_at")
      .eq("id", redemption_id)
      .maybeSingle();
    if (!red || red.user_id !== user.id) fail("Cadeau introuvable");
    if (red.status !== "pending" || red.claimed_at) fail("Ce cadeau a déjà été récupéré");

    const { data: existing } = await db.from("cart_items").select("id").eq("gift_redemption_id", redemption_id).maybeSingle();
    if (existing) return { success: true, already: true };

    const { data: prod } = await db.from("products").select("product_type").eq("id", red.product_id).maybeSingle();
    const types = (prod?.product_type || "").split(",").map((t: string) => t.trim()).filter(Boolean);
    const preferred = ["SERVICES", "ENVOIE POSTAL", "MEET-UP", "LIVRAISON"].find((t) => types.includes(t)) || types[0] || null;

    let variantLabelEnc: string | null = null;
    if (red.variant_id) {
      const { data: v } = await db.from("product_variants").select("label").eq("id", red.variant_id).maybeSingle();
      variantLabelEnc = v?.label ?? null;
    }
    const { error } = await db.from("cart_items").insert({
      user_id: user.id,
      product_id: red.product_id,
      variant_id: red.variant_id,
      variant_label: variantLabelEnc,
      quantity: 1,
      price: 0,
      selected_product_type: preferred,
      gift_redemption_id: redemption_id,
    });
    if (error) fail(error.message);
    return { success: true };
  }

  if (action === "claim_via_ticket") {
    const redemption_id = String(body.redemption_id || "");
    if (!redemption_id) fail("redemption_id requis");
    const { data: red } = await db
      .from("gift_redemptions")
      .select("id, user_id, product_id, variant_id, product_name, variant_label, points_spent, status, claimed_at")
      .eq("id", redemption_id)
      .maybeSingle();
    if (!red || red.user_id !== user.id) fail("Cadeau introuvable");
    if (red.status !== "pending" || red.claimed_at) fail("Ce cadeau a déjà été récupéré");

    const productName = (await safeDecrypt(red.product_name)) || "Cadeau";
    const variantLabel = red.variant_label || null;

    const { data: order, error: oErr } = await db
      .from("orders")
      .insert({ user_id: user.id, total: 0, status: "en_attente", payment_method: "gift" })
      .select("id")
      .single();
    if (oErr) fail(oErr.message);

    const { error: oiErr } = await db.from("order_items").insert({
      order_id: order.id,
      product_id: red.product_id,
      product_name: productName,
      variant_label: variantLabel,
      quantity: 1,
      price: 0,
    });
    if (oiErr) fail(oiErr.message);

    const { data: ticket, error: tErr } = await db
      .from("support_tickets")
      .insert({ order_id: order.id, user_id: user.id })
      .select("id")
      .single();
    if (tErr) fail(tErr.message);

    const systemMsg = `🎁 Récupération d'un cadeau\n\nProduit : ${productName}${variantLabel ? `\nVariante : ${variantLabel}` : ""}\nPoints dépensés : ${red.points_spent} pts\n\nL'équipe va te livrer ton cadeau via ce chat.`;
    await db.from("ticket_messages").insert({
      ticket_id: ticket.id,
      sender_id: user.id,
      sender_type: "admin",
      encrypted_content: await encryptAES(systemMsg),
    });

    await db
      .from("gift_redemptions")
      .update({ status: "claimed", claimed_at: new Date().toISOString() })
      .eq("id", redemption_id);

    try {
      await notifyAdmin("gift_redeemed", {
        username: user.username,
        product: productName,
        variant: variantLabel || "",
        points: red.points_spent,
      });
    } catch {
      /* ignore */
    }

    return { success: true, ticket_id: ticket.id, order_id: order.id };
  }

  if (action === "redeem") {
    const gift_item_id = String(body.gift_item_id || "");
    if (!gift_item_id) fail("gift_item_id requis");

    const { data: gift } = await db
      .from("gift_items")
      .select("id, product_id, variant_id, points_cost, is_active")
      .eq("id", gift_item_id)
      .maybeSingle();
    if (!gift || !gift.is_active) fail("Cadeau indisponible");

    const { data: u2 } = await db.from("app_users").select("points_balance, username").eq("id", user.id).maybeSingle();
    const balance = u2?.points_balance ?? 0;
    if (balance < gift.points_cost) fail("Solde de points insuffisant");

    const [{ data: prod }, varRes] = await Promise.all([
      db.from("products").select("name").eq("id", gift.product_id).maybeSingle(),
      gift.variant_id
        ? db.from("product_variants").select("label").eq("id", gift.variant_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const productName = await safeDecrypt(prod?.name);
    const variantLabel = (varRes as any)?.data?.label || null;

    const newBalance = balance - gift.points_cost;
    const { data: upRows, error: upErr } = await db
      .from("app_users")
      .update({ points_balance: newBalance })
      .eq("id", user.id)
      .eq("points_balance", balance)
      .select("id");
    if (upErr) fail(upErr.message);
    if (!upRows || upRows.length === 0) fail("Solde modifié entre temps, réessayez");

    const { data: redemption, error: rErr } = await db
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
      await db.from("app_users").update({ points_balance: balance }).eq("id", user.id);
      fail(rErr.message);
    }

    try {
      await notifyAdmin("gift_redeemed", {
        username: u2?.username || user.username,
        product: productName || "",
        variant: variantLabel || "",
        points: gift.points_cost,
      });
    } catch {
      /* ignore */
    }

    return { success: true, redemption, new_points_balance: newBalance };
  }

  if (user.grade !== "Admin") fail("Accès refusé");

  if (action === "admin_list") {
    return { success: true, gifts: await listGifts() };
  }

  if (action === "admin_search_products") {
    const q = String(body.query || "").trim().toLowerCase();
    const { data: prods } = await db.from("products").select("id, name, image_url, image_urls, price").order("sort_order");
    const decryptedProds = await Promise.all(
      ((prods || []) as any[]).map(async (p: any) => ({
        id: p.id,
        name: (await safeDecrypt(p.name)) || "",
        image_url: p.image_url || (Array.isArray(p.image_urls) ? p.image_urls[0] : null),
        price: Number(p.price),
      })),
    );
    const filtered = q ? decryptedProds.filter((p) => p.name.toLowerCase().includes(q)) : decryptedProds;
    const limited = filtered.slice(0, 30);
    const ids = limited.map((p) => p.id);
    const { data: variants } = ids.length
      ? await db
          .from("product_variants")
          .select("id, product_id, label, price, promo_price, sort_order")
          .in("product_id", ids)
          .order("sort_order")
      : { data: [] };
    const byProd = new Map<string, any[]>();
    for (const v of ((variants || []) as any[])) {
      const arr = byProd.get(v.product_id) || [];
      arr.push(v);
      byProd.set(v.product_id, arr);
    }
    return { success: true, products: limited.map((p) => ({ ...p, variants: byProd.get(p.id) || [] })) };
  }

  if (action === "admin_upsert") {
    const id = body.id ? String(body.id) : null;
    const product_id = String(body.product_id || "");
    const variant_id = body.variant_id ? String(body.variant_id) : null;
    const points_cost = Number(body.points_cost);
    const sort_order = Number(body.sort_order ?? 0);
    const is_active = body.is_active !== false;
    if (!product_id || !Number.isFinite(points_cost) || points_cost < 0) fail("Champs invalides");
    const payload = { product_id, variant_id, points_cost, sort_order, is_active };
    const { error } = id
      ? await db.from("gift_items").update(payload).eq("id", id)
      : await db.from("gift_items").insert(payload);
    if (error) fail(error.message);
    return { success: true };
  }

  if (action === "admin_delete") {
    const id = String(body.id || "");
    if (!id) fail("id requis");
    const { error } = await db.from("gift_items").delete().eq("id", id);
    if (error) fail(error.message);
    return { success: true };
  }

  if (action === "admin_list_redemptions") {
    const { data } = await db.from("gift_redemptions").select("*").order("created_at", { ascending: false }).limit(200);
    return { success: true, redemptions: data || [] };
  }

  if (action === "admin_update_redemption") {
    const id = String(body.id || "");
    const status = String(body.status || "");
    const admin_note = body.admin_note != null ? String(body.admin_note) : null;
    if (!id) fail("id requis");
    const { error } = await db.from("gift_redemptions").update({ status, admin_note }).eq("id", id);
    if (error) fail(error.message);
    return { success: true };
  }

  if (action === "admin_rewards_config_list") {
    const { data } = await db
      .from("points_rewards_config")
      .select("rule_key, label, points, enabled, tiers, updated_at")
      .order("rule_key");
    return { success: true, rules: data || [] };
  }

  if (action === "admin_rewards_config_update") {
    const rules = Array.isArray(body.rules) ? body.rules : null;
    if (!rules) fail("rules requis");
    for (const r of rules) {
      const rule_key = String(r.rule_key || "");
      const points = Number(r.points);
      const enabled = r.enabled !== false;
      if (!rule_key || !Number.isFinite(points) || points < 0) continue;
      const tiers: { min_total: number; points: number }[] = [];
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
      await db.from("points_rewards_config").update({ points: Math.round(points), enabled, tiers }).eq("rule_key", rule_key);
    }
    return { success: true };
  }

  fail("Action inconnue");
}
