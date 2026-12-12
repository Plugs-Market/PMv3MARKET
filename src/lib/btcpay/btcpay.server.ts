/**
 * BTCPay Server (Greenfield API) — shop-side integration.
 * Credits happen only after re-reading the invoice from the BTCPay API;
 * webhook payloads are never trusted on their own.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { encryptAES, decryptAES } from "@/lib/crypto/aes.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";
import {
  normalizeServerUrl, normalizeStatus, validateAmount, validateStoreId, BTCPAY_WEBHOOK_EVENTS, decideInvoice,
} from "./btcpay-core";
import { notifyUserText, notifyAdminText } from "@/lib/server/notify-telegram.server";

const db = () => supabaseAdmin as any;

export type BtcpayConfig = {
  serverUrl: string; storeId: string; apiKey: string; webhookSecret: string | null;
  webhookId: string | null; enabled: boolean; speedPolicy: string; expirationMinutes: number;
  /** 4.146.4 — libellés désactivés depuis PMV3 KEY (colonne absente avant la migration 0054 : []). */
  disabledMethods: string[];
};

async function loadRow() {
  const { data } = await db().from("btcpay_settings").select("*").eq("id", 1).maybeSingle();
  return data as Record<string, any> | null;
}

let pmCache: { at: number; key: string; groups: import("./btcpay-core").PaymentMethodGroup[] } | null = null;

export async function loadConfig(): Promise<BtcpayConfig | null> {
  const r = await loadRow();
  if (!r?.server_url || !r?.store_id || !r?.api_key_encrypted) return null;
  return {
    serverUrl: r.server_url, storeId: r.store_id,
    apiKey: await decryptAES(r.api_key_encrypted),
    webhookSecret: r.webhook_secret_encrypted ? await decryptAES(r.webhook_secret_encrypted) : null,
    webhookId: r.webhook_id ?? null, enabled: !!r.enabled,
    speedPolicy: r.speed_policy || "MediumSpeed", expirationMinutes: Number(r.invoice_expiration_minutes) || 30,
    disabledMethods: Array.isArray(r.disabled_methods) ? r.disabled_methods.map(String) : [],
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
    disabled_methods: Array.isArray(r?.disabled_methods) ? r.disabled_methods : [],
  };
}

export function webhookUrl(): string {
  const base = siteBaseUrl().replace(/\/+$/, "");
  return base ? `${base}/api/public/btcpay-webhook` : "/api/public/btcpay-webhook";
}

export async function saveSettings(p: Record<string, unknown>) {
  pmCache = null;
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
  const paymentMethods = await invoiceMethods(cfg);
  const inv = await api(cfg, "POST", `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices`, {
    amount: amount.toFixed(2), currency: "EUR",
    metadata: { orderId: opts.orderId ?? `recharge-${opts.userId}`, pmv2_kind: opts.kind, pmv2_user: opts.userId },
    checkout: {
      speedPolicy: cfg.speedPolicy, expirationMinutes: cfg.expirationMinutes,
      ...(paymentMethods ? { paymentMethods } : {}),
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
    const { deliverStoredKeys } = await import("@/lib/keys/keys-admin.server");
    await deliverStoredKeys(orderId);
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
  const { data: row } = await db().from("btcpay_invoices")
    .select("id, status, credited_at, paid_at, payment_flag, kind, order_id, user_id, amount_eur")
    .eq("btcpay_id", btcpayId).maybeSingle();
  if (!row) return { result: "unknown_invoice" };
  const inv = await api(cfg, "GET", `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/invoices/${encodeURIComponent(btcpayId)}`);
  const status = normalizeStatus(inv?.status);
  const d = decideInvoice(status, inv?.additionalStatus, !!row.credited_at);
  const paidNow = status === "Settled" || status === "Processing" || d.flag !== null;
  await db().from("btcpay_invoices").update({
    status, additional_status: inv?.additionalStatus ?? null, last_event: event ?? null, raw: inv,
    payment_flag: d.flag ?? row.payment_flag ?? null,
    amount_paid_crypto: inv?.amountPaid != null ? String(inv.amountPaid).slice(0, 64) : null,
    paid_at: row.paid_at ?? (paidNow ? new Date().toISOString() : null),
    updated_at: new Date().toISOString(),
  }).eq("id", row.id);
  if (d.alertAdmin && d.flag !== row.payment_flag) {
    const label = d.flag === "partial" ? "Paiement PARTIEL" : "Paiement EN RETARD";
    void notifyAdminText(`⚠️ <b>BTCPay — ${label}</b>\nFacture ${btcpayId} (${row.amount_eur} €, ${row.kind}). À vérifier dans le panel.`);
  }
  if (d.credit) {
    const res = await creditRow(row.id);
    if (res?.["result"] === "wallet_credited" || res?.["result"] === "order_paid") await notifyCustomer(row.id, row.user_id, row.kind, row.amount_eur, "paid");
    return { status, flag: d.flag, ...res };
  }
  if (d.cancelOrder) {
    if (row.kind === "order" && row.order_id) {
      await db().from("orders").update({ status: "annulee" }).eq("id", row.order_id).eq("status", "en_attente").eq("payment_method", "btcpay");
    }
    if (status === "Expired") await notifyCustomer(row.id, row.user_id, row.kind, row.amount_eur, "expired");
  }
  return { status, flag: d.flag, result: "synced" };
}

async function notifyCustomer(id: string, userId: string, kind: string, amount: number, what: "paid" | "expired") {
  const { data } = await db().from("btcpay_invoices").update({ notified_at: new Date().toISOString() })
    .eq("id", id).is("notified_at", null).select("id").maybeSingle();
  if (!data) return; // already notified once
  const text = what === "paid"
    ? (kind === "recharge" ? `✅ Votre recharge de <b>${amount} €</b> a été créditée.` : `✅ Votre paiement de <b>${amount} €</b> est confirmé. Merci !`)
    : `⌛ Votre facture BTCPay de <b>${amount} €</b> a expiré sans paiement.`;
  void notifyUserText(userId, text);
}

/** Records a webhook delivery; returns false when this delivery was already processed. */
export async function recordWebhookEvent(e: {
  deliveryId: string | null; type: string; invoiceId: string | null; isRedelivery: boolean; signatureOk: boolean; result: string; error?: string | null;
}): Promise<{ id: string | null; duplicate: boolean }> {
  const row = {
    delivery_id: e.deliveryId, event_type: e.type || null, btcpay_invoice_id: e.invoiceId,
    is_redelivery: e.isRedelivery, signature_ok: e.signatureOk, result: e.result, error: e.error?.slice(0, 300) ?? null,
  };
  const { data, error } = await db().from("btcpay_webhook_events").insert(row).select("id").maybeSingle();
  if (error) {
    if (error.code === "23505") {
      const { data: prev } = await db().from("btcpay_webhook_events").select("id, result").eq("delivery_id", e.deliveryId).maybeSingle();
      // A delivery that failed before may be retried; a processed one is a duplicate.
      if (prev && prev.result !== "failed") return { id: prev.id, duplicate: true };
      return { id: prev?.id ?? null, duplicate: false };
    }
    console.error("btcpay webhook log", error.message);
    return { id: null, duplicate: false };
  }
  return { id: data?.id ?? null, duplicate: false };
}

export async function finishWebhookEvent(id: string | null, result: string, error?: string | null) {
  if (!id) return;
  await db().from("btcpay_webhook_events").update({ result, error: error?.slice(0, 300) ?? null, received_at: new Date().toISOString() }).eq("id", id);
  if (result === "invalid_signature") {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db().from("btcpay_webhook_events").select("id", { count: "exact", head: true })
      .eq("result", "invalid_signature").gte("received_at", since);
    if (count === 3) void notifyAdminText("🚨 <b>BTCPay</b> : 3 appels webhook à signature invalide en 1 h. Reconfigurez le webhook depuis le panel.");
  }
}

export async function listWebhookEvents(p: Record<string, unknown>) {
  const limit = Math.min(Math.max(Number(p["limit"]) || 50, 1), 200);
  const offset = Math.max(Number(p["offset"]) || 0, 0);
  let q = db().from("btcpay_webhook_events").select("*", { count: "exact" })
    .order("received_at", { ascending: false }).range(offset, offset + limit - 1);
  if (typeof p["result"] === "string" && /^[a-z_]{2,40}$/.test(p["result"])) q = q.eq("result", p["result"]);
  if (typeof p["invoice_id"] === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(p["invoice_id"])) q = q.eq("btcpay_invoice_id", p["invoice_id"]);
  const { data, error, count } = await q;
  if (error) throw new Error(`btcpay_events_failed: ${error.message}`);
  return { events: data ?? [], total: count ?? 0 };
}

/** Webhook health: BTCPay-side state + recent deliveries + local journal summary. */
export async function webhookStatus() {
  const cfg = await requireConfig();
  const since = new Date(Date.now() - 86400_000).toISOString();
  const [{ data: last }, { count: failures }] = await Promise.all([
    db().from("btcpay_webhook_events").select("received_at, event_type, result").order("received_at", { ascending: false }).limit(1).maybeSingle(),
    db().from("btcpay_webhook_events").select("id", { count: "exact", head: true }).in("result", ["failed", "invalid_signature"]).gte("received_at", since),
  ]);
  let remote: any = null; let deliveries: any[] = []; let remoteError: string | null = null;
  if (cfg.webhookId) {
    const base = `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/webhooks/${encodeURIComponent(cfg.webhookId)}`;
    try {
      remote = await api(cfg, "GET", base);
      const list = await api(cfg, "GET", `${base}/deliveries?count=20`);
      deliveries = (Array.isArray(list) ? list : []).map((x: any) => ({
        id: x.id, timestamp: x.timestamp, http_code: x.httpCode ?? null, status: x.status, error: x.errorMessage ?? null,
      }));
    } catch (e) { remoteError = e instanceof Error ? e.message : "error"; }
  }
  return {
    configured: !!cfg.webhookId && !!cfg.webhookSecret,
    active: !!remote?.enabled, url: remote?.url ?? webhookUrl(),
    last_received_at: last?.received_at ?? null, last_event: last?.event_type ?? null, last_result: last?.result ?? null,
    failures_24h: failures ?? 0,
    remote_failed: deliveries.filter((x) => x.status === "Failed").length,
    deliveries, remote_error: remoteError,
  };
}

async function webhookBase() {
  const cfg = await requireConfig();
  if (!cfg.webhookId) throw new Error("btcpay_webhook_not_configured");
  return { cfg, base: `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/webhooks/${encodeURIComponent(cfg.webhookId)}` };
}

export async function webhookTest() {
  const { cfg, base } = await webhookBase();
  const r = await api(cfg, "POST", `${base}/test/InvoiceSettled`);
  return { ok: !!r?.success, error: r?.errorMessage ?? null };
}

/** Redelivers one delivery, or every failed one among the last 20 when none is given. */
export async function webhookRedeliver(deliveryId?: unknown) {
  const { cfg, base } = await webhookBase();
  let ids: string[];
  if (typeof deliveryId === "string" && deliveryId) {
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(deliveryId)) throw new Error("btcpay_invalid_delivery_id");
    ids = [deliveryId];
  } else {
    const list = await api(cfg, "GET", `${base}/deliveries?count=20`);
    ids = (Array.isArray(list) ? list : []).filter((x: any) => x.status === "Failed").map((x: any) => String(x.id));
  }
  const out: unknown[] = [];
  for (const id of ids) {
    try { await api(cfg, "POST", `${base}/deliveries/${encodeURIComponent(id)}/redeliver`); out.push({ id, ok: true }); }
    catch (e) { out.push({ id, ok: false, error: e instanceof Error ? e.message : "error" }); }
  }
  return { redelivered: out.filter((x: any) => x.ok).length, results: out };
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
    .select("id, btcpay_id, kind, user_id, order_id, amount_eur, status, additional_status, payment_flag, amount_paid_crypto, checkout_link, credited_at, paid_at, last_event, notified_at, created_at, updated_at", { count: "exact" })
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

/** 4.146.4 — moyens actifs du magasin BTCPay regroupés par libellé (5 min de cache, jamais vide en cache). */
async function storeMethodGroups(cfg: BtcpayConfig, fresh = false) {
  const key = `${cfg.serverUrl}|${cfg.storeId}`;
  if (!fresh && pmCache && pmCache.key === key && Date.now() - pmCache.at < 5 * 60_000) return pmCache.groups;
  const { groupPaymentMethods } = await import("./btcpay-core");
  const groups = groupPaymentMethods(await api(cfg, "GET", `/api/v1/stores/${encodeURIComponent(cfg.storeId)}/payment-methods?onlyEnabled=true`));
  // Une liste vide (magasin sans portefeuille, erreur) n'est jamais gardée en cache.
  pmCache = groups.length ? { at: Date.now(), key, groups } : null;
  return groups;
}

/** Public labels of payment methods enabled on the BTCPay store, minus those disabled in PMV3 KEY. */
export async function listStorePaymentMethods(): Promise<string[]> {
  try {
    const cfg = await loadConfig();
    if (!cfg?.enabled) return [];
    return (await storeMethodGroups(cfg)).filter((g) => !cfg.disabledMethods.includes(g.label)).map((g) => g.label);
  } catch (e) {
    console.error("btcpay payment methods", e instanceof Error ? e.message : e);
    return [];
  }
}

/** Vue du panel (4.146.4) : moyens du magasin + activé / désactivé. Lue dès que la configuration est valide. */
export async function paymentMethodsView() {
  const cfg = await loadConfig();
  if (!cfg) return { methods: [] as string[], available: [] as { label: string; ids: string[]; enabled: boolean }[], disabled: [] as string[] };
  let groups: Awaited<ReturnType<typeof storeMethodGroups>> = [];
  try {
    groups = await storeMethodGroups(cfg, true);
  } catch (e) {
    console.error("btcpay payment methods", e instanceof Error ? e.message : e);
    throw e;
  }
  const available = groups.map((g) => ({ label: g.label, ids: g.ids, enabled: !cfg.disabledMethods.includes(g.label) }));
  return { methods: available.filter((m) => m.enabled).map((m) => m.label), available, disabled: cfg.disabledMethods };
}

/** Enregistre les moyens désactivés (au moins un moyen du magasin doit rester actif). */
export async function setDisabledMethods(raw: unknown) {
  const { cleanDisabledMethods } = await import("./btcpay-core");
  const disabled = cleanDisabledMethods(raw);
  const cfg = await requireConfig();
  const groups = await storeMethodGroups(cfg, true);
  if (groups.length && groups.every((g) => disabled.includes(g.label))) throw new Error("btcpay_all_methods_disabled");
  const { error } = await db().from("btcpay_settings").update({ disabled_methods: disabled, updated_at: new Date().toISOString() }).eq("id", 1);
  if (error) throw new Error(`btcpay_settings_save_failed: ${error.message}`);
  return paymentMethodsView();
}

/** Moyens imposés à une nouvelle facture (undefined = tous ceux du magasin). */
async function invoiceMethods(cfg: BtcpayConfig): Promise<string[] | undefined> {
  if (!cfg.disabledMethods.length) return undefined;
  const { allowedMethodIds } = await import("./btcpay-core");
  return allowedMethodIds(await storeMethodGroups(cfg), cfg.disabledMethods);
}

/* ======== Gestionnaire de factures BTCPay (Greenfield, toutes origines) ========
 * Les factures « externes » (créées hors boutique) sont consultables et gérables
 * mais ne créditent JAMAIS un wallet ni une commande : seules les lignes de
 * btcpay_invoices passent par syncInvoice → credit_btcpay_invoice.
 * ============================================================================ */
async function storePath(sub = "") {
  const cfg = await requireConfig();
  return { cfg, base: `/api/v1/stores/${encodeURIComponent(cfg.storeId)}${sub}` };
}

async function localIdMap(ids: string[]) {
  if (!ids.length) return new Map<string, any>();
  const { data } = await db().from("btcpay_invoices").select("id, btcpay_id, kind, user_id, order_id, credited_at").in("btcpay_id", ids);
  return new Map((data ?? []).map((r: any) => [r.btcpay_id, r]));
}

export async function remoteListInvoices(p: Record<string, unknown>) {
  const { buildRemoteInvoiceQuery, remoteOrigin } = await import("./btcpay-core");
  const { cfg, base } = await storePath("/invoices");
  const list = (await api(cfg, "GET", `${base}?${buildRemoteInvoiceQuery(p)}`)) as any[];
  const local = await localIdMap((list ?? []).map((i) => String(i.id)));
  const ids = new Set<string>([...local.keys()].map(String));
  const originFilter = p["origin"] === "shop" || p["origin"] === "external" ? p["origin"] : null;
  const invoices = (list ?? []).map((i) => {
    const l = local.get(String(i.id));
    return {
      id: i.id, origin: remoteOrigin(String(i.id), ids), status: i.status, additional_status: i.additionalStatus ?? null,
      amount: i.amount, currency: i.currency, type: i.type ?? null, archived: !!i.archived,
      created_time: i.createdTime ?? null, expiration_time: i.expirationTime ?? null, monitoring_expiration: i.monitoringExpiration ?? null,
      checkout_link: i.checkoutLink ?? null, receipt_link: i.receipt?.enabled === false ? null : `${cfg.serverUrl}/i/${i.id}/receipt`,
      order_id: i.metadata?.orderId ?? null, buyer_email: i.metadata?.buyerEmail ?? null, item_desc: i.metadata?.itemDesc ?? null,
      metadata: i.metadata ?? {}, local: l ? { id: l.id, kind: l.kind, user_id: l.user_id, order_id: l.order_id, credited: !!l.credited_at } : null,
    };
  }).filter((i) => !originFilter || i.origin === originFilter);
  return { invoices, count: invoices.length, server_url: cfg.serverUrl, store_id: cfg.storeId };
}

export async function remoteGetInvoice(idRaw: unknown) {
  const { safeRemoteId } = await import("./btcpay-core");
  const id = safeRemoteId(idRaw);
  const { cfg, base } = await storePath(`/invoices/${encodeURIComponent(id)}`);
  const [inv, methods] = await Promise.all([
    api(cfg, "GET", base),
    api(cfg, "GET", `${base}/payment-methods?includeSensitive=false&onlyAccountedPayments=false`).catch(() => []),
  ]);
  const l = (await localIdMap([id])).get(id);
  return {
    invoice: inv, payment_methods: methods, origin: l ? "shop" : "external",
    local: l ? { id: l.id, kind: l.kind, user_id: l.user_id, order_id: l.order_id, credited: !!l.credited_at } : null,
    btcpay_url: `${cfg.serverUrl}/invoices/${encodeURIComponent(id)}`,
  };
}

export async function remotePaymentMethods(idRaw: unknown) {
  const { safeRemoteId } = await import("./btcpay-core");
  const id = safeRemoteId(idRaw);
  const { cfg, base } = await storePath(`/invoices/${encodeURIComponent(id)}/payment-methods`);
  return { payment_methods: await api(cfg, "GET", `${base}?includeSensitive=false&onlyAccountedPayments=false`) };
}

/** Settled/Invalid on BTCPay. Shop invoices are then re-read via syncInvoice (credit-once path). */
export async function remoteMarkStatus(idRaw: unknown, statusRaw: unknown) {
  const { safeRemoteId } = await import("./btcpay-core");
  const id = safeRemoteId(idRaw);
  const status = String(statusRaw);
  if (status !== "Settled" && status !== "Invalid") throw new Error("btcpay_invalid_status");
  const l = (await localIdMap([id])).get(id);
  if (status === "Invalid" && l?.credited_at) throw new Error("btcpay_already_credited");
  const { cfg, base } = await storePath(`/invoices/${encodeURIComponent(id)}/status`);
  const inv = await api(cfg, "POST", base, { status });
  if (l) {
    if (status === "Invalid") return { origin: "shop", ...(await markInvalid(l.id)) };
    return { origin: "shop", sync: await syncInvoice(id, "admin_mark_settled") };
  }
  return { origin: "external", status: inv?.status ?? status, credited: false };
}

export async function remoteArchive(idRaw: unknown, archive: boolean) {
  const { safeRemoteId } = await import("./btcpay-core");
  const id = safeRemoteId(idRaw);
  const { cfg, base } = await storePath(`/invoices/${encodeURIComponent(id)}`);
  if (archive) await api(cfg, "DELETE", base);
  else await api(cfg, "POST", `${base}/unarchive`);
  return { ok: true, archived: archive };
}

export async function remoteActivateMethod(idRaw: unknown, pmRaw: unknown) {
  const { safeRemoteId } = await import("./btcpay-core");
  const id = safeRemoteId(idRaw);
  const pm = safeRemoteId(pmRaw, "payment_method");
  const { cfg, base } = await storePath(`/invoices/${encodeURIComponent(id)}/payment-methods/${encodeURIComponent(pm)}/activate`);
  await api(cfg, "POST", base);
  return { ok: true };
}

/** Creates a BTCPay refund (pull payment) — returns its claim link. Funds leave the BTCPay wallet. */
export async function remoteRefund(idRaw: unknown, p: Record<string, unknown>) {
  const { safeRemoteId } = await import("./btcpay-core");
  const id = safeRemoteId(idRaw);
  const variants = ["RateThen", "CurrentRate", "Fiat", "OverpaidAmount", "Custom"];
  const refundVariant = variants.includes(String(p["refund_variant"])) ? String(p["refund_variant"]) : "RateThen";
  const body: Record<string, unknown> = { refundVariant };
  if (typeof p["name"] === "string") body["name"] = p["name"].slice(0, 100);
  if (typeof p["description"] === "string") body["description"] = p["description"].slice(0, 500);
  if (typeof p["payment_method"] === "string") body["paymentMethod"] = safeRemoteId(p["payment_method"], "payment_method");
  if (p["subtract_percentage"] !== undefined) {
    const n = Number(p["subtract_percentage"]);
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error("btcpay_invalid_subtract_percentage");
    body["subtractPercentage"] = String(n);
  }
  if (refundVariant === "Custom") {
    body["customAmount"] = String(validateAmount(p["custom_amount"]));
    body["customCurrency"] = String(p["custom_currency"] ?? "EUR").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12);
  }
  const { cfg, base } = await storePath(`/invoices/${encodeURIComponent(id)}/refund`);
  const r = await api(cfg, "POST", base, body);
  return { refund: r, claim_link: r?.viewLink ?? (r?.id ? `${cfg.serverUrl}/pull-payments/${r.id}` : null) };
}

/** Manual invoice from the panel. Never tracked in btcpay_invoices → never credits anything. */
export async function remoteCreateInvoice(p: Record<string, unknown>) {
  const amount = validateAmount(p["amount"]);
  const currency = String(p["currency"] ?? "EUR").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12) || "EUR";
  const metadata: Record<string, unknown> = { pmv2Source: "admin_manual" };
  if (typeof p["description"] === "string" && p["description"].trim()) metadata["itemDesc"] = p["description"].trim().slice(0, 200);
  if (typeof p["order_id"] === "string" && p["order_id"].trim()) metadata["orderId"] = p["order_id"].trim().slice(0, 100);
  if (typeof p["buyer_email"] === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p["buyer_email"])) metadata["buyerEmail"] = p["buyer_email"];
  const { cfg, base } = await storePath("/invoices");
  const exp = Math.min(Math.max(Math.round(Number(p["expiration_minutes"])) || cfg.expirationMinutes, 5), 10080);
  const paymentMethods = await invoiceMethods(cfg);
  const inv = await api(cfg, "POST", base, {
    amount: String(amount), currency, metadata,
    checkout: { speedPolicy: cfg.speedPolicy, expirationMinutes: exp, ...(paymentMethods ? { paymentMethods } : {}) },
  });
  return { id: inv?.id, checkout_link: inv?.checkoutLink ?? null, status: inv?.status, origin: "external" };
}

/** Latest v2 PAY invoice of a user's pending order, re-synced; payable only while New/Processing. */
export async function resumeUserOrderInvoice(userId: string, orderId: string) {
  const { data: order } = await db().from("orders").select("id, status, payment_method").eq("id", orderId).eq("user_id", userId).maybeSingle();
  if (!order) return { success: false as const, error: "Commande introuvable" };
  if (order.status !== "en_attente") return { success: false as const, error: "Cette commande n'est plus en attente de paiement" };
  const { data: inv } = await db().from("btcpay_invoices").select("id, btcpay_id, status, credited_at, checkout_link")
    .eq("order_id", orderId).eq("user_id", userId).eq("kind", "order").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!inv) return { success: false as const, error: "Aucune facture v2 PAY pour cette commande" };
  let status = inv.status as string;
  if (!inv.credited_at) {
    try { await syncInvoice(inv.btcpay_id, "user_resume"); } catch { /* keep stored state */ }
    const { data: fresh } = await db().from("btcpay_invoices").select("status, credited_at").eq("id", inv.id).maybeSingle();
    if (fresh?.credited_at) return { success: false as const, error: "Cette facture est déjà payée" };
    status = (fresh?.status as string) ?? status;
  } else return { success: false as const, error: "Cette facture est déjà payée" };
  if (status === "Settled") return { success: false as const, error: "Cette facture est déjà payée" };
  if (status !== "New" && status !== "Processing") return { success: false as const, error: "Facture expirée ou annulée" };
  if (!inv.checkout_link) return { success: false as const, error: "Lien de paiement indisponible" };
  return { success: true as const, checkout_link: inv.checkout_link as string, status };
}
