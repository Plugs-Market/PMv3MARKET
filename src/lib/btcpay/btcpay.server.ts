/**
 * BTCPay Server (Greenfield API) — shop-side integration.
 * Credits happen only after re-reading the invoice from the BTCPay API;
 * webhook payloads are never trusted on their own.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { encryptAES, decryptAES } from "@/lib/crypto/aes.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";
import {
  normalizeServerUrl, normalizeStatus, validateAmount, validateStoreId, BTCPAY_WEBHOOK_EVENTS,
} from "./btcpay-core";

const db = () => supabaseAdmin as any;

export type BtcpayConfig = {
  serverUrl: string; storeId: string; apiKey: string; webhookSecret: string | null;
  webhookId: string | null; enabled: boolean; speedPolicy: string; expirationMinutes: number;
};

async function loadRow() {
  const { data } = await db().from("btcpay_settings").select("*").eq("id", 1).maybeSingle();
  return data as Record<string, any> | null;
}

export async function loadConfig(): Promise<BtcpayConfig | null> {
  const r = await loadRow();
  if (!r?.server_url || !r?.store_id || !r?.api_key_encrypted) return null;
  return {
    serverUrl: r.server_url, storeId: r.store_id,
    apiKey: await decryptAES(r.api_key_encrypted),
    webhookSecret: r.webhook_secret_encrypted ? await decryptAES(r.webhook_secret_encrypted) : null,
    webhookId: r.webhook_id ?? null, enabled: !!r.enabled,
    speedPolicy: r.speed_policy || "MediumSpeed", expirationMinutes: Number(r.invoice_expiration_minutes) || 30,
  };
}

/** Public-safe view of the settings (never returns key or secret). */
export async function settingsView() {
  const r = await loadRow();
  return {
    server_url: r?.server_url ?? null, store_id: r?.store_id ?? null,
    api_key_configured: !!r?.api_key_encrypted, webhook_configured: !!r?.webhook_secret_encrypted,
    webhook_id: r?.webhook_id ?? null, enabled: !!r?.enabled,
    speed_policy: r?.speed_policy ?? "MediumSpeed", invoice_expiration_minutes: r?.invoice_expiration_minutes ?? 30,
    webhook_url: webhookUrl(),
  };
}

export function webhookUrl(): string {
  const base = siteBaseUrl().replace(/\/+$/, "");
  return base ? `${base}/api/public/btcpay-webhook` : "/api/public/btcpay-webhook";
}

export async function saveSettings(p: Record<string, unknown>) {
  const patch: Record<string, unknown> = { id: 1, updated_at: new Date().toISOString() };
  if (p["server_url"] !== undefined) patch["server_url"] = normalizeServerUrl(p["server_url"]);
  if (p["store_id"] !== undefined) patch["store_id"] = validateStoreId(p["store_id"]);
  if (typeof p["api_key"] === "string" && p["api_key"].trim()) {
    const k = p["api_key"].trim();
    if (!/^[A-Za-z0-9]{20,128}$/.test(k)) throw new Error("btcpay_invalid_api_key");
    patch["api_key_encrypted"] = await encryptAES(k);
  }
  if (typeof p["webhook_secret"] === "string" && p["webhook_secret"].trim()) {
    patch["webhook_secret_encrypted"] = await encryptAES(p["webhook_secret"].trim());
  }
  if (typeof p["enabled"] === "boolean") patch["enabled"] = p["enabled"];
  if (typeof p["speed_policy"] === "string" && ["HighSpeed", "MediumSpeed", "LowMediumSpeed", "LowSpeed"].includes(p["speed_policy"])) {
    patch["speed_policy"] = p["speed_policy"];
  }
  if (p["invoice_expiration_minutes"] !== undefined) {
    const n = Math.round(Number(p["invoice_expiration_minutes"]));
    if (!Number.isFinite(n) || n < 5 || n > 1440) throw new Error("btcpay_invalid_expiration");
    patch["invoice_expiration_minutes"] = n;
  }
  const { error } = await db().from("btcpay_settings").upsert(patch, { onConflict: "id" });
  if (error) throw new Error(`btcpay_settings_save_failed: ${error.message}`);
  if (typeof p["enabled"] === "boolean") {
    if (p["enabled"] && !(await loadConfig())) throw new Error("btcpay_not_configured");
    await db().from("payment_methods").update({ is_enabled: p["enabled"] }).eq("code", "btcpay");
  }
  return settingsView();
}

async function api(cfg: BtcpayConfig, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${cfg.serverUrl}${path}`, {
    method,
    headers: { Authorization: `token ${cfg.apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text.slice(0, 300);
    try { const j = JSON.parse(text); msg = j.message || j[0]?.message || msg; } catch { /* keep text */ }
    throw new Error(`btcpay_api_${res.status}: ${msg}`);
  }
  return text ? JSON.parse(text) : null;
}

async function requireConfig(): Promise<BtcpayConfig> {
  const cfg = await loadConfig();
  if (!cfg) throw new Error("btcpay_not_configured");
  return cfg;
}

export async function testConnection() {
  const cfg = await requireConfig();
  const store = await api(cfg, "GET", `/api/v1/stores/${encodeURIComponent(cfg.storeId)}`);
  return { ok: true, store_name: store?.name ?? null, default_currency: store?.defaultCurrency ?? null };
}

/** Creates (or replaces) the store webhook pointing at this shop and stores its secret. */
export async function ensureWebhook(siteUrl?: unknown) {
  const cfg = await requireConfig();
  const base = typeof siteUrl === "string" && /^https:\/\//.test(siteUrl) ? siteUrl.replace(/\/+$/, "") : null;
  const url = base ? `${base}/api/public/btcpay-webhook` : webhookUrl();
  if (!/^https:\/\//.test(url)) throw new Error("btcpay_site_url_required");
  const secret = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const payload = {
    url, enabled: true, automaticRedelivery: true, secret,
    authorizedEvents: { everything: false, specificEvents: BTCPAY_WEBHOOK_EVENTS },
  };
  const sid = encodeURIComponent(cfg.storeId);
  let hook: any;
  if (cfg.webhookId) {
    try { hook = await api(cfg, "PUT", `/api/v1/stores/${sid}/webhooks/${encodeURIComponent(cfg.webhookId)}`, payload); }
    catch { hook = null; }
  }
  if (!hook) hook = await api(cfg, "POST", `/api/v1/stores/${sid}/webhooks`, payload);
  await db().from("btcpay_settings").update({
    webhook_id: hook?.id ?? null, webhook_secret_encrypted: await encryptAES(secret), updated_at: new Date().toISOString(),
  }).eq("id", 1);
  return { ok: true, webhook_id: hook?.id ?? null, url };
}

export async function isBtcpayEnabled(): Promise<boolean> {
  const [{ data: pm }, cfg] = await Promise.all([
    db().from("payment_methods").select("is_enabled").eq("code", "btcpay").maybeSingle(),
    loadConfig(),
  ]);
  return !!pm?.is_enabled && !!cfg?.enabled;
}

/** Creates a BTCPay invoice. Amount must already be computed server-side. */
export async function createBtcpayInvoice(opts: {
  kind: "recharge" | "order"; userId: string; amountEur: number; orderId?: string | null; redirectUrl?: string | null;
}) {
  const cfg = await requireConfig();
  if (!cfg.enabled) throw new Error("btcpay_disabled");
  const amount = validateAmount(opts.amountEur, 0.5, 100000);
  const inv = await api(cfg, "POST", `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices`, {
    amount: amount.toFixed(2), currency: "EUR",
    metadata: { orderId: opts.orderId ?? `recharge-${opts.userId}`, pmv2_kind: opts.kind, pmv2_user: opts.userId },
    checkout: {
      speedPolicy: cfg.speedPolicy, expirationMinutes: cfg.expirationMinutes,
      ...(opts.redirectUrl ? { redirectURL: opts.redirectUrl, redirectAutomatically: true } : {}),
    },
  });
  if (!inv?.id) throw new Error("btcpay_invoice_create_failed");
  const { data, error } = await db().from("btcpay_invoices").insert({
    btcpay_id: inv.id, kind: opts.kind, user_id: opts.userId, order_id: opts.orderId ?? null,
    amount_eur: amount, status: normalizeStatus(inv.status), checkout_link: inv.checkoutLink ?? null, raw: inv,
  }).select("id, btcpay_id, checkout_link, status, amount_eur").single();
  if (error) throw new Error(`btcpay_invoice_store_failed: ${error.message}`);
  return data as { id: string; btcpay_id: string; checkout_link: string | null; status: string; amount_eur: number };
}

async function afterOrderPaid(orderId: string) {
  try {
    const { autoForwardPaidOrder } = await import("@/lib/server/reseller-forward.server");
    await autoForwardPaidOrder(db(), orderId);
  } catch { /* non bloquant */ }
  try {
    const { deliverStoredKeys } = await import("@/lib/keys/keys-admin.server");
    await deliverStoredKeys(orderId);
  } catch { /* non bloquant */ }
  try {
    const { triggerBitrefillFulfill, triggerKinguinFulfill } = await import("@/lib/webhooks/fulfill-triggers.server");
    triggerBitrefillFulfill(orderId);
    triggerKinguinFulfill(orderId);
  } catch { /* non bloquant */ }
}

async function creditRow(id: string) {
  const { data, error } = await db().rpc("credit_btcpay_invoice", { p_invoice_id: id });
  if (error) throw new Error(`btcpay_credit_failed: ${error.message}`);
  const res = data as Record<string, any>;
  if (res?.["result"] === "order_paid" && res["order_id"]) await afterOrderPaid(String(res["order_id"]));
  return res;
}

/** Re-reads one invoice from BTCPay and applies its state (credit once when Settled). */
export async function syncInvoice(btcpayId: string, event?: string) {
  const cfg = await requireConfig();
  const { data: row } = await db().from("btcpay_invoices").select("id, status, credited_at").eq("btcpay_id", btcpayId).maybeSingle();
  if (!row) return { result: "unknown_invoice" };
  const inv = await api(cfg, "GET", `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices/${encodeURIComponent(btcpayId)}`);
  const status = normalizeStatus(inv?.status);
  await db().from("btcpay_invoices").update({
    status, additional_status: inv?.additionalStatus ?? null, last_event: event ?? null, raw: inv,
    paid_at: status === "Settled" || status === "Processing" ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  }).eq("id", row.id);
  if (status === "Settled" && !row.credited_at) return { status, ...(await creditRow(row.id)) };
  if ((status === "Expired" || status === "Invalid")) {
    const { data: r2 } = await db().from("btcpay_invoices").select("kind, order_id, credited_at").eq("id", row.id).maybeSingle();
    if (r2?.kind === "order" && r2.order_id && !r2.credited_at) {
      await db().from("orders").update({ status: "annulee" }).eq("id", r2.order_id).eq("status", "en_attente").eq("payment_method", "btcpay");
    }
  }
  return { status, result: "synced" };
}

/** Safety net: re-checks recent unsettled invoices. */
export async function syncPendingInvoices(limit = 25) {
  const since = new Date(Date.now() - 3 * 86400_000).toISOString();
  const { data } = await db().from("btcpay_invoices").select("btcpay_id")
    .in("status", ["New", "Processing"]).gte("created_at", since).order("created_at", { ascending: false }).limit(limit);
  const out: unknown[] = [];
  for (const r of data ?? []) {
    try { out.push({ id: r.btcpay_id, ...(await syncInvoice(r.btcpay_id, "poll")) }); }
    catch (e) { out.push({ id: r.btcpay_id, error: e instanceof Error ? e.message : "error" }); }
  }
  return { checked: out.length, results: out };
}

export async function listInvoices(p: Record<string, unknown>) {
  const limit = Math.min(Math.max(Number(p["limit"]) || 50, 1), 200);
  const offset = Math.max(Number(p["offset"]) || 0, 0);
  let q = db().from("btcpay_invoices")
    .select("id, btcpay_id, kind, user_id, order_id, amount_eur, status, additional_status, checkout_link, credited_at, paid_at, last_event, created_at, updated_at", { count: "exact" })
    .order("created_at", { ascending: false }).range(offset, offset + limit - 1);
  if (typeof p["status"] === "string" && p["status"]) q = q.eq("status", p["status"]);
  if (typeof p["kind"] === "string" && p["kind"]) q = q.eq("kind", p["kind"]);
  if (typeof p["user_id"] === "string" && p["user_id"]) q = q.eq("user_id", p["user_id"]);
  const { data, error, count } = await q;
  if (error) throw new Error(`btcpay_list_failed: ${error.message}`);
  const ids = [...new Set((data ?? []).map((r: any) => r.user_id))];
  const { data: users } = ids.length ? await db().from("app_users").select("id, username").in("id", ids) : { data: [] };
  const names = new Map((users ?? []).map((u: any) => [u.id, u.username]));
  return { invoices: (data ?? []).map((r: any) => ({ ...r, username: names.get(r.user_id) ?? null })), total: count ?? 0 };
}

export async function getInvoice(id: string) {
  const { data } = await db().from("btcpay_invoices").select("*").or(`id.eq.${/^[0-9a-f-]{36}$/i.test(id) ? id : "00000000-0000-0000-0000-000000000000"},btcpay_id.eq.${id.replace(/[^A-Za-z0-9_-]/g, "")}`).maybeSingle();
  if (!data) throw new Error("btcpay_invoice_not_found");
  return data;
}

/** Admin manual credit: marks the invoice Settled locally then credits once. */
export async function manualCredit(id: string) {
  const row = await getInvoice(id);
  if (row.credited_at) return { result: "already_credited" };
  await db().from("btcpay_invoices").update({ status: "Settled", last_event: "manual_credit", updated_at: new Date().toISOString() }).eq("id", row.id);
  return creditRow(row.id);
}

export async function markInvalid(id: string) {
  const row = await getInvoice(id);
  if (row.credited_at) throw new Error("btcpay_already_credited");
  const cfg = await requireConfig();
  try {
    await api(cfg, "POST", `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices/${encodeURIComponent(row.btcpay_id)}/status`, { status: "Invalid" });
  } catch { /* BTCPay may refuse for already-final invoices */ }
  await db().from("btcpay_invoices").update({ status: "Invalid", last_event: "manual_invalid", updated_at: new Date().toISOString() }).eq("id", row.id);
  if (row.kind === "order" && row.order_id) {
    await db().from("orders").update({ status: "annulee" }).eq("id", row.order_id).eq("status", "en_attente");
  }
  return { ok: true };
}

/** Status for the end user (own invoices only). */
export async function userInvoiceStatus(userId: string, id: string) {
  const { data } = await db().from("btcpay_invoices").select("id, status, credited_at, amount_eur, kind, order_id, checkout_link, btcpay_id")
    .eq("id", id).eq("user_id", userId).maybeSingle();
  if (!data) throw new Error("btcpay_invoice_not_found");
  if (!data.credited_at && (data.status === "New" || data.status === "Processing")) {
    try { await syncInvoice(data.btcpay_id, "user_poll"); } catch { /* keep stored state */ }
    const { data: fresh } = await db().from("btcpay_invoices").select("status, credited_at").eq("id", id).maybeSingle();
    return { id, status: fresh?.status ?? data.status, credited: !!fresh?.credited_at, amount_eur: data.amount_eur, kind: data.kind, order_id: data.order_id, checkout_link: data.checkout_link };
  }
  return { id, status: data.status, credited: !!data.credited_at, amount_eur: data.amount_eur, kind: data.kind, order_id: data.order_id, checkout_link: data.checkout_link };
}
