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
      const { data: payouts, error } = await supabase
        .from("reseller_payouts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) return json({ error: error.message }, 500);
      const rows = payouts || [];
      const orderIds = [...new Set(rows.map((r: any) => r.order_id).filter(Boolean))];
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
      const purchases = rows.map((r: any) => ({ ...r, order: ordersMap.get(r.order_id) || null }));
      const totalCost = purchases.reduce((s: number, r: any) => s + (Number(r.amount_eur) || 0), 0);
      const totalSale = purchases.reduce(
        (s: number, r: any) => s + (Number(r.order?.total) || 0),
        0,
      );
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
