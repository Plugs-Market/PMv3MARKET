// Supplier-side management of Reseller API keys.
// Actions: list | create | update | delete
// Raw keys are shown ONCE at creation, then only the SHA-256 hash is stored.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { decryptAES, encryptAES } from "../_shared/aes.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function generateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `rsk_live_${out}`;
}

const clampPercent = (v: unknown) => Math.max(0, Math.min(95, Number(v) || 0));

const sanitizeUuidArray = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200)
    : [];

const sanitizeIps = (v: unknown): string[] =>
  Array.isArray(v)
    ? v
        .filter((x) => typeof x === "string" && /^[0-9a-fA-F.:]{3,45}$/.test(x.trim()))
        .map((x) => x.trim())
        .slice(0, 50)
    : [];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    const { action, session_token } = body;

    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    if (action === "list") {
      const [keysRes, catsRes] = await Promise.all([
        supabase
          .from("reseller_api_keys")
          .select(
            "id, label, key_prefix, is_active, discount_percent, allowed_category_ids, allowed_ips, last_used_at, notes, created_at",
          )
          .order("created_at", { ascending: false }),
        supabase.from("categories").select("id, name, sort_order").order("sort_order"),
      ]);
      const categories = await Promise.all(
        (catsRes.data || []).map(async (c: any) => ({ id: c.id, name: await decryptAES(c.name) })),
      );
      return json({ success: true, keys: keysRes.data || [], categories });
    }

    if (action === "create") {
      const label = String(body.label || "").trim().slice(0, 80);
      if (!label) return json({ error: "Nom de la clé requis" }, 400);
      const raw = generateKey();
      const { data, error } = await supabase
        .from("reseller_api_keys")
        .insert({
          label,
          key_hash: await sha256Hex(raw),
          key_prefix: raw.slice(0, 17),
          discount_percent: clampPercent(body.discount_percent),
          allowed_category_ids: sanitizeUuidArray(body.allowed_category_ids),
          allowed_ips: sanitizeIps(body.allowed_ips),
          notes: typeof body.notes === "string" ? body.notes.slice(0, 500) : null,
          created_by: admin.id as string,
        })
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, id: data.id, api_key: raw });
    }

    if (action === "update") {
      const id = String(body.id || "");
      if (!id) return json({ error: "id requis" }, 400);
      const updates: Record<string, unknown> = {};
      if (typeof body.label === "string") updates.label = body.label.trim().slice(0, 80);
      if (body.discount_percent !== undefined) updates.discount_percent = clampPercent(body.discount_percent);
      if (body.allowed_category_ids !== undefined)
        updates.allowed_category_ids = sanitizeUuidArray(body.allowed_category_ids);
      if (body.allowed_ips !== undefined) updates.allowed_ips = sanitizeIps(body.allowed_ips);
      if (body.is_active !== undefined) updates.is_active = !!body.is_active;
      if (body.notes !== undefined)
        updates.notes = typeof body.notes === "string" ? body.notes.slice(0, 500) : null;
      const { error } = await supabase.from("reseller_api_keys").update(updates).eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "delete") {
      const id = String(body.id || "");
      if (!id) return json({ error: "id requis" }, 400);
      const { error } = await supabase.from("reseller_api_keys").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    // ---- Reseller activity dashboards -------------------------------------

    // VENTES : ce que mes revendeurs m'ont acheté via mes clés API
    if (action === "list_sales") {
      const { data, error } = await supabase
        .from("reseller_sales")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) return json({ error: error.message }, 500);
      const sales = data || [];
      const total = sales.reduce((s: number, r: any) => s + (Number(r.amount_eur) || 0), 0);
      return json({ success: true, sales, total_eur: Math.round(total * 100) / 100 });
    }

    // ACHATS : ventes sur ma boutique de produits importés d'un revendeur
    if (action === "list_purchases") {
      // 1) produits encore présents liés à un revendeur (via source_id ou métadonnées d'import)
      const { data: prods } = await supabase
        .from("products")
        .select("id, reseller_source_id, reseller_meta");
      const { data: sources } = await supabase
        .from("reseller_sources")
        .select("id, label, default_markup_percent");
      const sourceById = new Map<string, any>((sources || []).map((s: any) => [s.id, s]));
      const sourceByLabel = new Map<string, any>(
        (sources || []).map((s: any) => [String(s.label || "").toLowerCase(), s]),
      );

      const prodInfo = new Map<string, any>();
      for (const p of prods || []) {
        const meta = (p.reseller_meta || {}) as any;
        const src =
          (p.reseller_source_id && sourceById.get(p.reseller_source_id)) ||
          (meta.supplier_label && sourceByLabel.get(String(meta.supplier_label).toLowerCase())) ||
          null;
        if (!src && !meta.supplier_label && !meta.reseller_price) continue;
        prodInfo.set(p.id, {
          source_id: src?.id || null,
          source_label: src?.label || meta.supplier_label || "Fournisseur",
          markup:
            Number(meta.markup_percent) || Number(src?.default_markup_percent) || 0,
          reseller_price: meta.reseller_price != null ? Number(meta.reseller_price) : null,
          supplier_name: meta.supplier_name || null,
        });
      }

      // 2) lignes de commande : snapshot revendeur (persistant même si le produit
      //    a été supprimé) + repli sur les produits encore présents.
      const itemCols =
        "id, order_id, product_id, product_name, variant_label, price, quantity, reseller_source_id, reseller_source_label, reseller_unit_cost_eur, reseller_markup_percent, reseller_supplier_name";
      const [snapRes, prodRes] = await Promise.all([
        supabase
          .from("order_items")
          .select(itemCols)
          .not("reseller_source_label", "is", null)
          .limit(2000),
        prodInfo.size > 0
          ? supabase.from("order_items").select(itemCols).in("product_id", [...prodInfo.keys()]).limit(2000)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      const itemsById = new Map<string, any>();
      for (const it of [...((snapRes as any).data || []), ...((prodRes as any).data || [])]) {
        itemsById.set(it.id, it);
      }
      const items = [...itemsById.values()];

      // 3) commandes + acheteurs (on inclut aussi les commandes connues via
      //    les paiements/transmissions revendeur, pour ne rien perdre)
      const { data: allPayouts } = await supabase
        .from("reseller_payouts")
        .select("order_id, source_id, source_label, amount_eur, status, currency, txid, created_at, items")
        .order("created_at", { ascending: false })
        .limit(1000);
      const { data: allForwards } = await supabase
        .from("reseller_order_forwards")
        .select(
          "order_id, source_id, source_label, status, sent_at, error, shipping_included, tracking_number, tracking_message, tracking_received_at, ticket_sent_at",
        )
        .limit(1000);

      const orderIds = [
        ...new Set([
          ...items.map((i: any) => i.order_id),
          ...(allPayouts || []).map((p: any) => p.order_id),
          ...(allForwards || []).map((f: any) => f.order_id),
        ].filter(Boolean)),
      ];
      if (orderIds.length === 0) {
        return json({ success: true, purchases: [], total_cost_eur: 0, total_sale_eur: 0 });
      }

      const ordersMap = new Map<string, any>();
      {
        const { data: orders } = await supabase
          .from("orders")
          .select("id, total, status, created_at, payment_method, user_id")
          .in("id", orderIds);
        const userIds = [...new Set((orders || []).map((o: any) => o.user_id).filter(Boolean))];
        const usersMap = new Map<string, string>();
        if (userIds.length) {
          const { data: users } = await supabase
            .from("app_users")
            .select("id, username")
            .in("id", userIds);
          for (const u of users || []) usersMap.set(u.id, u.username);
        }
        for (const o of orders || []) {
          ordersMap.set(o.id, { ...o, username: usersMap.get(o.user_id) || null });
        }
      }

      // 4) paiements / transmissions indexés
      const payoutKey = (o: string, s: string | null) => `${o}::${s || ""}`;
      const labelKey = (o: string, l: string | null) => `${o}::label:${String(l || "").toLowerCase()}`;
      const payoutMap = new Map<string, any>();
      for (const p of allPayouts || []) {
        payoutMap.set(p.source_id ? payoutKey(p.order_id, p.source_id) : labelKey(p.order_id, p.source_label), p);
      }
      const forwardMap = new Map<string, any>();
      for (const f of allForwards || []) {
        forwardMap.set(f.source_id ? payoutKey(f.order_id, f.source_id) : labelKey(f.order_id, f.source_label), f);
      }

      // 5) regroupement par commande + fournisseur
      const groups = new Map<string, any>();
      const makeGroup = (key: string, orderId: string, sourceId: string | null, sourceLabel: string) => {
        let g = groups.get(key);
        if (g) return g;
        const order = ordersMap.get(orderId) || null;
        const payout = payoutMap.get(key) || null;
        const fwd = forwardMap.get(key) || null;
        g = {
          id: key,
          order_id: orderId,
          source_id: sourceId,
          source_label: payout?.source_label || fwd?.source_label || sourceLabel,
          amount_eur: 0,
          sale_eur: 0,
          status: payout?.status || "non payé",
          currency: payout?.currency || null,
          txid: payout?.txid || null,
          created_at: order?.created_at || payout?.created_at || fwd?.sent_at || null,
          forward_status: fwd?.status || null,
          forwarded_at: fwd?.sent_at || null,
          forward_error: fwd?.error || null,
          tracking_number: fwd?.tracking_number || null,
          tracking_message: fwd?.tracking_message || null,
          tracking_received_at: fwd?.tracking_received_at || null,
          ticket_sent_at: fwd?.ticket_sent_at || null,
          order,
          items: [],
        };
        groups.set(key, g);
        return g;
      };

      for (const it of items) {
        const fallback = prodInfo.get(it.product_id);
        const sourceId = it.reseller_source_id || fallback?.source_id || null;
        const sourceLabel = it.reseller_source_label || fallback?.source_label || "Fournisseur";
        const markup =
          it.reseller_markup_percent != null
            ? Number(it.reseller_markup_percent)
            : Number(fallback?.markup) || 0;
        const resellerPrice =
          it.reseller_unit_cost_eur != null
            ? Number(it.reseller_unit_cost_eur)
            : fallback?.reseller_price ?? null;

        const key = sourceId ? payoutKey(it.order_id, sourceId) : labelKey(it.order_id, sourceLabel);
        const line = Number(it.price) * Number(it.quantity || 1);
        const unitCost =
          resellerPrice != null && resellerPrice > 0
            ? resellerPrice
            : Number(it.price) / (1 + markup / 100);
        const cost = unitCost * Number(it.quantity || 1);

        const g = makeGroup(key, it.order_id, sourceId, sourceLabel);
        g.amount_eur += cost;
        g.sale_eur += line;
        g.items.push({
          product_name: it.reseller_supplier_name || fallback?.supplier_name || it.product_name,
          variant_label: it.variant_label,
          quantity: it.quantity,
          price: it.price,
        });
      }

      // 5b) achats historiques sans lignes de commande retrouvables :
      //     on les reconstruit depuis le paiement / la transmission archivés.
      for (const p of allPayouts || []) {
        const key = p.source_id ? payoutKey(p.order_id, p.source_id) : labelKey(p.order_id, p.source_label);
        if (groups.has(key)) continue;
        const g = makeGroup(key, p.order_id, p.source_id || null, p.source_label || "Fournisseur");
        g.amount_eur = Number(p.amount_eur) || 0;
        const arr = Array.isArray(p.items) ? p.items : [];
        for (const li of arr) {
          const qty = Number(li.quantity || 1);
          const price = Number(li.sale_price ?? li.unit_cost_eur ?? 0);
          g.sale_eur += price * qty;
          g.items.push({
            product_name: li.product_name || "Produit supprimé",
            variant_label: li.variant_label || null,
            quantity: qty,
            price,
          });
        }
      }
      for (const f of allForwards || []) {
        const key = f.source_id ? payoutKey(f.order_id, f.source_id) : labelKey(f.order_id, f.source_label);
        if (groups.has(key)) continue;
        makeGroup(key, f.order_id, f.source_id || null, f.source_label || "Fournisseur");
      }


      const purchases = [...groups.values()]
        .map((g) => ({
          ...g,
          amount_eur: Math.round(g.amount_eur * 100) / 100,
          sale_eur: Math.round(g.sale_eur * 100) / 100,
        }))
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
        .slice(0, 300);

      const totalCost = purchases.reduce((s: number, r: any) => s + (Number(r.amount_eur) || 0), 0);
      const totalSale = purchases.reduce((s: number, r: any) => s + (Number(r.sale_eur) || 0), 0);
      return json({
        success: true,
        purchases,
        total_cost_eur: Math.round(totalCost * 100) / 100,
        total_sale_eur: Math.round(totalSale * 100) / 100,
      });
    }

    // ENVOI DE LA COMMANDE AU REVENDEUR (fournisseur)
    // Transmet uniquement : produits concernés + champs de livraison saisis par
    // l'acheteur. Aucune info de compte / paiement / autre produit n'est envoyée.
    if (action === "forward_order") {
      const orderId = String(body.order_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "Commande invalide" }, 400);
      const sourceId = typeof body.source_id === "string" && /^[0-9a-f-]{36}$/i.test(body.source_id)
        ? body.source_id
        : null;
      if (!sourceId) return json({ error: "Fournisseur inconnu pour cette commande" }, 400);

      // Un envoi réussi suffit : on n'autorise pas de renvoi de la commande.
      const { data: alreadySent } = await supabase
        .from("reseller_order_forwards")
        .select("id, status")
        .eq("order_id", orderId)
        .eq("source_id", sourceId)
        .maybeSingle();
      if (alreadySent && alreadySent.status === "sent") {
        return json({ error: "Cette commande a déjà été transmise à ce revendeur" }, 409);
      }

      const { data: source } = await supabase
        .from("reseller_sources")
        .select("id, label, base_url, api_key_encrypted, is_active, default_markup_percent")
        .eq("id", sourceId)
        .maybeSingle();
      if (!source) return json({ error: "Fournisseur introuvable" }, 404);
      if (source.is_active === false) return json({ error: "Fournisseur désactivé" }, 400);

      // produits de cette commande appartenant à ce fournisseur
      const { data: orderItems } = await supabase
        .from("order_items")
        .select(
          "product_id, product_name, variant_label, price, quantity, reseller_source_id, reseller_source_label, reseller_unit_cost_eur, reseller_markup_percent, reseller_supplier_name",
        )
        .eq("order_id", orderId);
      if (!orderItems || orderItems.length === 0) return json({ error: "Commande vide" }, 400);

      const { data: prods } = await supabase
        .from("products")
        .select("id, reseller_source_id, reseller_meta")
        .in("id", orderItems.map((i: any) => i.product_id).filter(Boolean));

      const infoById = new Map<string, any>();
      for (const p of prods || []) {
        const meta = (p.reseller_meta || {}) as any;
        const matches =
          p.reseller_source_id === sourceId ||
          (!p.reseller_source_id &&
            String(meta.supplier_label || "").toLowerCase() === String(source.label || "").toLowerCase());
        if (!matches) continue;
        infoById.set(p.id, {
          markup: Number(meta.markup_percent) || Number(source.default_markup_percent) || 0,
          reseller_price: meta.reseller_price != null ? Number(meta.reseller_price) : null,
          supplier_name: meta.supplier_name || null,
        });
      }

      const items: any[] = [];
      let amount = 0;
      for (const it of orderItems) {
        // Snapshot enregistré à la commande : reste valide même si le produit a été supprimé.
        const snapshotMatches =
          it.reseller_source_id === sourceId ||
          (!it.reseller_source_id &&
            !!it.reseller_source_label &&
            String(it.reseller_source_label).toLowerCase() === String(source.label || "").toLowerCase());
        const info = snapshotMatches
          ? {
              markup:
                it.reseller_markup_percent != null
                  ? Number(it.reseller_markup_percent)
                  : Number(source.default_markup_percent) || 0,
              reseller_price:
                it.reseller_unit_cost_eur != null ? Number(it.reseller_unit_cost_eur) : null,
              supplier_name: it.reseller_supplier_name || null,
            }
          : infoById.get(it.product_id);
        if (!info) continue;
        const qty = Number(it.quantity || 1);
        const unitCost =
          info.reseller_price != null && info.reseller_price > 0
            ? info.reseller_price
            : Number(it.price) / (1 + info.markup / 100);
        amount += unitCost * qty;
        items.push({
          product_name: info.supplier_name || it.product_name,
          variant_label: it.variant_label,
          quantity: qty,
          price: Math.round(unitCost * 100) / 100,
        });
      }
      if (items.length === 0) return json({ error: "Aucun produit de ce fournisseur dans la commande" }, 400);

      // champs de livraison (mode postal) saisis par l'acheteur
      const { data: shipRows } = await supabase
        .from("order_shipping_fields")
        .select("field_label, encrypted_value")
        .eq("order_id", orderId);
      const shipping_info: { label: string; value: string }[] = [];
      for (const r of shipRows || []) {
        try {
          const value = await decryptAES(r.encrypted_value);
          if (value) shipping_info.push({ label: r.field_label || "Champ", value });
        } catch { /* ignore */ }
      }

      const { data: settings } = await supabase
        .from("site_settings")
        .select("site_title")
        .limit(1)
        .maybeSingle();

      // Secret de rappel : permet au fournisseur de nous pousser automatiquement
      // le suivi de colis dès qu'il le publie (ou le modifie) sur sa boutique.
      const { data: prevFwd } = await supabase
        .from("reseller_order_forwards")
        .select("callback_secret")
        .eq("order_id", orderId)
        .eq("source_id", sourceId)
        .maybeSingle();
      const callbackSecret =
        (prevFwd?.callback_secret as string | null) ||
        Array.from(crypto.getRandomValues(new Uint8Array(24)))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      const callbackUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/reseller-tracking-callback`;

      let status = "sent";
      let errMsg: string | null = null;
      try {
        const apiKey = await decryptAES(source.api_key_encrypted);
        const res = await fetch(source.base_url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
          body: JSON.stringify({
            action: "notify_sale",
            remote_order_ref: orderId,
            buyer_shop: settings?.site_title || null,
            amount_eur: Math.round(amount * 100) / 100,
            items,
            shipping_info,
            // Rappel automatique du suivi vers notre boutique
            callback_url: callbackUrl,
            callback_secret: callbackSecret,
            // La commande est transmise mais PAS encore payée : le fournisseur
            // ne doit voir "received" qu'après réception réelle des fonds
            // (notify_sale renvoyé par reseller-payout après diffusion du tx).
            status: "pending",
            fulfillment_status: "à préparer",
          }),
        });
        const text = await res.text();
        if (!res.ok) {
          let parsed: any = {};
          try { parsed = JSON.parse(text); } catch { /* ignore */ }
          throw new Error(parsed?.error || `HTTP ${res.status}`);
        }
      } catch (e: any) {
        status = "failed";
        errMsg = String(e?.message || "Envoi impossible").slice(0, 400);
      }

      const forwardRow = {
        order_id: orderId,
        source_id: sourceId,
        source_label: source.label,
        items,
        shipping_included: shipping_info.length > 0,
        amount_eur: Math.round(amount * 100) / 100,
        status,
        error: errMsg,
        callback_secret: callbackSecret,
        sent_by: admin.id as string,
        sent_at: new Date().toISOString(),
      };

      const { data: existingFwd } = await supabase
        .from("reseller_order_forwards")
        .select("id")
        .eq("order_id", orderId)
        .eq("source_id", sourceId)
        .maybeSingle();
      if (existingFwd) {
        await supabase.from("reseller_order_forwards").update(forwardRow).eq("id", existingFwd.id);
      } else {
        await supabase.from("reseller_order_forwards").insert(forwardRow);
      }

      if (status === "failed") return json({ error: errMsg }, 502);
      return json({
        success: true,
        items_sent: items.length,
        shipping_fields_sent: shipping_info.length,
      });
    }

    // CÔTÉ VENTES (fournisseur) : ajouter/mettre à jour le suivi de colis et un
    // message de détails, puis le publier pour la boutique revendeuse.
    if (action === "set_sale_tracking") {
      const saleId = String(body.sale_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(saleId)) return json({ error: "Vente invalide" }, 400);
      const tracking = typeof body.tracking_number === "string"
        ? body.tracking_number.trim().slice(0, 120)
        : "";
      const message = typeof body.tracking_message === "string"
        ? body.tracking_message.trim().slice(0, 2000)
        : "";
      if (!tracking && !message) {
        return json({ error: "Renseignez un suivi ou un message" }, 400);
      }
      const now = new Date().toISOString();
      const fulfillment = tracking ? "expédiée" : "en cours";
      const { data: sale, error } = await supabase
        .from("reseller_sales")
        .update({
          tracking_number: tracking || null,
          tracking_message: message || null,
          tracking_sent_at: now,
          fulfillment_status: fulfillment,
          updated_at: now,
        })
        .eq("id", saleId)
        .select("id, remote_order_ref, callback_url, callback_secret")
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);

      // PUSH AUTOMATIQUE vers la boutique revendeuse (création ET modification).
      let pushed = false;
      let pushError: string | null = null;
      if (sale?.callback_url && sale?.callback_secret) {
        try {
          const res = await fetch(sale.callback_url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              order_ref: sale.remote_order_ref,
              secret: sale.callback_secret,
              tracking_number: tracking || null,
              tracking_message: message || null,
              fulfillment_status: fulfillment,
            }),
          });
          const txt = await res.text();
          if (!res.ok) {
            let parsed: any = {};
            try { parsed = JSON.parse(txt); } catch { /* ignore */ }
            throw new Error(parsed?.error || `HTTP ${res.status}`);
          }
          pushed = true;
        } catch (e: any) {
          pushError = String(e?.message || "Envoi automatique impossible").slice(0, 300);
        }
        await supabase
          .from("reseller_sales")
          .update({ tracking_pushed_at: pushed ? now : null, tracking_push_error: pushError })
          .eq("id", saleId);
      }

      return json({ success: true, tracking_sent_at: now, pushed, push_error: pushError });
    }


    // CÔTÉ ACHATS : récupérer le suivi publié par le fournisseur pour ma commande.
    if (action === "sync_forward_tracking") {
      const orderId = String(body.order_id || "");
      const sourceId = String(body.source_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^[0-9a-f-]{36}$/i.test(sourceId)) {
        return json({ error: "Paramètres invalides" }, 400);
      }
      const { data: source } = await supabase
        .from("reseller_sources")
        .select("id, label, base_url, api_key_encrypted, is_active")
        .eq("id", sourceId)
        .maybeSingle();
      if (!source) return json({ error: "Fournisseur introuvable" }, 404);

      let payload: any = null;
      try {
        const apiKey = await decryptAES(source.api_key_encrypted);
        const res = await fetch(source.base_url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
          body: JSON.stringify({ action: "order_status", remote_order_ref: orderId }),
        });
        const text = await res.text();
        try { payload = JSON.parse(text); } catch { payload = null; }
        if (!res.ok) return json({ error: payload?.error || `HTTP ${res.status}` }, 502);
      } catch (e: any) {
        return json({ error: String(e?.message || "Synchronisation impossible").slice(0, 300) }, 502);
      }

      const tracking = typeof payload?.tracking_number === "string" ? payload.tracking_number.slice(0, 120) : null;
      const message = typeof payload?.tracking_message === "string" ? payload.tracking_message.slice(0, 2000) : null;
      await supabase
        .from("reseller_order_forwards")
        .update({
          tracking_number: tracking,
          tracking_message: message,
          tracking_received_at: tracking || message ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("order_id", orderId)
        .eq("source_id", sourceId);

      // Transmission automatique au client (uniquement si le suivi a changé).
      const auto = await deliverTrackingToTicket(supabase, {
        orderId,
        sourceId,
        senderId: admin.id as string,
      });

      return json({
        success: true,
        tracking_number: tracking,
        tracking_message: message,
        fulfillment_status: payload?.fulfillment_status ?? null,
        ticket_sent: auto.sent,
      });
    }


    // CÔTÉ ACHATS : transmettre le suivi reçu à l'acheteur dans son ticket support.
    if (action === "send_tracking_to_ticket") {
      const orderId = String(body.order_id || "");
      const sourceId = String(body.source_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^[0-9a-f-]{36}$/i.test(sourceId)) {
        return json({ error: "Paramètres invalides" }, 400);
      }
      const { data: fwd } = await supabase
        .from("reseller_order_forwards")
        .select("id, tracking_number, tracking_message")
        .eq("order_id", orderId)
        .eq("source_id", sourceId)
        .maybeSingle();
      if (!fwd || !fwd.tracking_number) {
        return json({ error: "Aucun numéro de suivi reçu du revendeur" }, 400);
      }

      const { data: order } = await supabase
        .from("orders")
        .select("id, user_id")
        .eq("id", orderId)
        .maybeSingle();
      if (!order?.user_id) return json({ error: "Commande sans compte client" }, 400);

      let ticketId: string | null = null;
      const { data: ticket } = await supabase
        .from("support_tickets")
        .select("id")
        .eq("order_id", orderId)
        .maybeSingle();
      if (ticket) {
        ticketId = ticket.id;
      } else {
        const { data: created, error: tErr } = await supabase
          .from("support_tickets")
          .insert({ order_id: orderId, user_id: order.user_id, status: "open" })
          .select("id")
          .single();
        if (tErr) return json({ error: tErr.message }, 500);
        ticketId = created.id;
      }

      // Seul le numéro de suivi est transmis au client.
      // Le message de détails du revendeur reste visible uniquement côté admin (page Achats).
      const content = ["📦 Suivi de votre commande", `Numéro de suivi : ${fwd.tracking_number}`].join("\n");


      const { error: mErr } = await supabase.from("ticket_messages").insert({
        ticket_id: ticketId,
        sender_id: admin.id as string,
        sender_type: "admin",
        encrypted_content: await encryptAES(content),
      });
      if (mErr) return json({ error: mErr.message }, 500);

      const now = new Date().toISOString();
      await supabase
        .from("support_tickets")
        .update({ status: "replied", updated_at: now })
        .eq("id", ticketId);
      await supabase
        .from("reseller_order_forwards")
        .update({ ticket_sent_at: now, updated_at: now })
        .eq("id", fwd.id);

      return json({ success: true, ticket_id: ticketId, sent_at: now });
    }


    // TRANSACTIONS : tous les mouvements crypto reçus + envoyés
    if (action === "list_transactions") {
      const [salesRes, payoutsRes] = await Promise.all([
        supabase
          .from("reseller_sales")
          .select("id, api_key_label, buyer_shop, amount_eur, currency, crypto_amount, destination_address, txid, status, remote_order_ref, created_at")
          .order("created_at", { ascending: false })
          .limit(300),
        supabase
          .from("reseller_payouts")
          .select("id, source_id, source_label, order_id, amount_eur, currency, crypto_amount, destination_address, txid, status, fee_eur, error, attempts, items, created_at, sent_at")
          .order("created_at", { ascending: false })
          .limit(300),
      ]);

      const incoming = (salesRes.data || []).map((r: any) => ({
        id: r.id,
        direction: "in" as const,
        counterparty: r.buyer_shop || r.api_key_label || "Revendeur",
        amount_eur: Number(r.amount_eur) || 0,
        currency: r.currency,
        crypto_amount: r.crypto_amount,
        address: r.destination_address,
        txid: r.txid,
        status: r.status,
        fee_eur: null,
        order_ref: r.remote_order_ref,
        at: r.created_at,
      }));
      const outgoing = (payoutsRes.data || []).map((r: any) => ({
        id: r.id,
        direction: "out" as const,
        counterparty: r.source_label || "Fournisseur",
        amount_eur: Number(r.amount_eur) || 0,
        currency: r.currency,
        crypto_amount: r.crypto_amount,
        address: r.destination_address,
        txid: r.txid,
        status: r.status,
        fee_eur: r.fee_eur,
        error: r.error,
        attempts: r.attempts,
        items: r.items || [],
        // Permet de relancer le paiement depuis la page Transactions
        order_id: r.order_id,
        source_id: r.source_id,
        order_ref: r.order_id,
        created_at: r.created_at,
        sent_at: r.sent_at,
        at: r.sent_at || r.created_at,
      }));

      const transactions = [...incoming, ...outgoing].sort(
        (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
      );
      const r2 = (n: number) => Math.round(n * 100) / 100;
      return json({
        success: true,
        transactions,
        total_in_eur: r2(
          incoming.filter((r) => r.status === "received" || r.status === "sent").reduce((s, r) => s + r.amount_eur, 0),
        ),
        total_out_eur: r2(outgoing.filter((r) => r.status === "sent").reduce((s, r) => s + r.amount_eur, 0)),
      });
    }

    return json({ error: "Action inconnue" }, 400);

  } catch (e: any) {
    console.error("[admin-reseller]", e);
    return json({ error: e?.message || "Erreur interne" }, 500);
  }
});
