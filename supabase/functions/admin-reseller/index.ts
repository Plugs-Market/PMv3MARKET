// Supplier-side management of Reseller API keys.
// Actions: list | create | update | delete
// Raw keys are shown ONCE at creation, then only the SHA-256 hash is stored.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { decryptAES } from "../_shared/aes.ts";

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
      // 1) produits liés à un revendeur (via source_id ou métadonnées d'import)
      const { data: prods, error: prodErr } = await supabase
        .from("products")
        .select("id, reseller_source_id, reseller_meta");
      if (prodErr) return json({ error: prodErr.message }, 500);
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
      if (prodInfo.size === 0) {
        return json({ success: true, purchases: [], total_cost_eur: 0, total_sale_eur: 0 });
      }

      // 2) lignes de commande sur ces produits
      const { data: items, error: itemErr } = await supabase
        .from("order_items")
        .select("id, order_id, product_id, product_name, variant_label, price, quantity")
        .in("product_id", [...prodInfo.keys()])
        .limit(1000);
      if (itemErr) return json({ error: itemErr.message }, 500);
      if (!items || items.length === 0) {
        return json({ success: true, purchases: [], total_cost_eur: 0, total_sale_eur: 0 });
      }

      // 3) commandes + acheteurs
      const orderIds = [...new Set(items.map((i: any) => i.order_id).filter(Boolean))];
      const ordersMap = new Map<string, any>();
      if (orderIds.length) {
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

      // 4) payouts existants (statut de paiement réel)
      const { data: payouts } = await supabase
        .from("reseller_payouts")
        .select("order_id, source_id, source_label, amount_eur, status, currency, txid, created_at")
        .in("order_id", orderIds);
      const payoutKey = (o: string, s: string | null) => `${o}::${s || ""}`;
      const payoutMap = new Map<string, any>();
      for (const p of payouts || []) payoutMap.set(payoutKey(p.order_id, p.source_id), p);

      // 4b) commandes déjà transmises au fournisseur
      const { data: forwards } = await supabase
        .from("reseller_order_forwards")
        .select("order_id, source_id, source_label, status, sent_at, error, shipping_included")
        .in("order_id", orderIds);
      const forwardMap = new Map<string, any>();
      for (const f of forwards || []) {
        const k = f.source_id
          ? payoutKey(f.order_id, f.source_id)
          : `${f.order_id}::label:${String(f.source_label || "").toLowerCase()}`;
        forwardMap.set(k, f);
      }


      // 5) regroupement par commande + fournisseur
      const groups = new Map<string, any>();
      for (const it of items) {
        const info = prodInfo.get(it.product_id);
        if (!info) continue;
        const key = info.source_id
          ? payoutKey(it.order_id, info.source_id)
          : `${it.order_id}::label:${String(info.source_label || "").toLowerCase()}`;
        const line = Number(it.price) * Number(it.quantity || 1);
        const unitCost =
          info.reseller_price != null && info.reseller_price > 0
            ? info.reseller_price
            : Number(it.price) / (1 + info.markup / 100);
        const cost = unitCost * Number(it.quantity || 1);
        let g = groups.get(key);
        if (!g) {
          const order = ordersMap.get(it.order_id) || null;
          const payout = payoutMap.get(key) || null;
          g = {
            id: key,
            order_id: it.order_id,
            source_id: info.source_id,
            source_label: payout?.source_label || info.source_label,
            amount_eur: 0,
            sale_eur: 0,
            status: payout?.status || "non payé",
            currency: payout?.currency || null,
            txid: payout?.txid || null,
            created_at: order?.created_at || payout?.created_at || null,
            forward_status: forwardMap.get(key)?.status || null,
            forwarded_at: forwardMap.get(key)?.sent_at || null,
            forward_error: forwardMap.get(key)?.error || null,
            order,
            items: [],
          };

          groups.set(key, g);
        }
        g.amount_eur += cost;
        g.sale_eur += line;
        g.items.push({
          product_name: info.supplier_name || it.product_name,
          variant_label: it.variant_label,
          quantity: it.quantity,
          price: it.price,
        });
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


    // TRANSACTIONS : tous les mouvements crypto reçus + envoyés
    if (action === "list_transactions") {
      const [salesRes, payoutsRes] = await Promise.all([
        supabase
          .from("reseller_sales")
          .select("id, api_key_label, buyer_shop, amount_eur, currency, crypto_amount, destination_address, txid, status, created_at")
          .order("created_at", { ascending: false })
          .limit(300),
        supabase
          .from("reseller_payouts")
          .select("id, source_label, order_id, amount_eur, currency, crypto_amount, destination_address, txid, status, fee_eur, created_at, sent_at")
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
        at: r.sent_at || r.created_at,
      }));

      const transactions = [...incoming, ...outgoing].sort(
        (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
      );
      const r2 = (n: number) => Math.round(n * 100) / 100;
      return json({
        success: true,
        transactions,
        total_in_eur: r2(incoming.reduce((s, r) => s + r.amount_eur, 0)),
        total_out_eur: r2(outgoing.filter((r) => r.status === "sent").reduce((s, r) => s + r.amount_eur, 0)),
      });
    }

    return json({ error: "Action inconnue" }, 400);

  } catch (e: any) {
    console.error("[admin-reseller]", e);
    return json({ error: e?.message || "Erreur interne" }, 500);
  }
});
