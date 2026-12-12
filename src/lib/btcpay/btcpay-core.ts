/** Pure BTCPay helpers (no I/O) — shared by server code and tests. */

export const BTCPAY_STATUSES = ["New", "Processing", "Settled", "Expired", "Invalid"] as const;
export type BtcpayStatus = (typeof BTCPAY_STATUSES)[number];

export function normalizeStatus(s: unknown): BtcpayStatus {
  return (BTCPAY_STATUSES as readonly string[]).includes(String(s)) ? (s as BtcpayStatus) : "New";
}

/** Server URL must be https, no path/query; returns it without trailing slash. */
export function normalizeServerUrl(raw: unknown): string {
  const v = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!/^https:\/\/[A-Za-z0-9.-]+(:[0-9]+)?$/.test(v)) throw new Error("btcpay_invalid_server_url");
  return v;
}

export function validateStoreId(raw: unknown): string {
  const v = String(raw ?? "").trim();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(v)) throw new Error("btcpay_invalid_store_id");
  return v;
}

export function validateAmount(raw: unknown, min = 1, max = 10000): number {
  const n = Math.round(Number(raw) * 100) / 100;
  if (!Number.isFinite(n) || n < min || n > max) throw new Error("btcpay_invalid_amount");
  return n;
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** Verifies the `BTCPay-Sig: sha256=<hex>` header over the raw body. */
export async function verifyBtcpaySignature(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header || !secret) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!m?.[1]) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  return safeEqual(sig, m[1].toLowerCase());
}

export const BTCPAY_WEBHOOK_EVENTS = [
  "InvoiceCreated", "InvoiceReceivedPayment", "InvoiceProcessing", "InvoicePaymentSettled",
  "InvoiceSettled", "InvoiceExpired", "InvoiceInvalid",
];

export type BtcpayPaymentFlag = "partial" | "overpaid" | "late" | null;
export type BtcpayDecision = { flag: BtcpayPaymentFlag; credit: boolean; cancelOrder: boolean; alertAdmin: boolean };

/**
 * Decides what to do with a re-read invoice. Only a Settled invoice is ever credited
 * (the SQL function re-checks it). Partial or late payments never cancel the order and
 * are left to the admin.
 */
export function decideInvoice(status: BtcpayStatus, additionalStatus: unknown, credited: boolean): BtcpayDecision {
  const a = String(additionalStatus ?? "");
  const flag: BtcpayPaymentFlag = a === "PaidPartial" ? "partial" : a === "PaidOver" ? "overpaid" : a === "PaidLate" ? "late" : null;
  const credit = status === "Settled" && !credited;
  const cancelOrder = (status === "Expired" || status === "Invalid") && !credited && flag !== "partial" && flag !== "late";
  const alertAdmin = !credited && (flag === "partial" || flag === "late");
  return { flag, credit, cancelOrder, alertAdmin };
}

/** Reads the delivery identifiers BTCPay puts in every webhook body. */
export function parseWebhookEvent(raw: string): {
  deliveryId: string | null; type: string; invoiceId: string | null; storeId: string | null; isRedelivery: boolean;
} | null {
  let e: Record<string, unknown>;
  try { e = JSON.parse(raw); } catch { return null; }
  if (!e || typeof e !== "object") return null;
  const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(v) ? v : null);
  return {
    deliveryId: id(e["deliveryId"]), type: String(e["type"] ?? "").slice(0, 64),
    invoiceId: id(e["invoiceId"]), storeId: typeof e["storeId"] === "string" ? e["storeId"] : null,
    isRedelivery: e["isRedelivery"] === true,
  };
}

/** Maps BTCPay payment method ids (BTC-CHAIN, BTC-LN, USDC-…) to short public labels, deduplicated. */
export type PaymentMethodGroup = { label: string; ids: string[] };

/** 4.146.4 — moyens actifs regroupés par libellé (BTC-CHAIN → BTC, BTC-LN → Lightning, USDT-* → USDT). */
export function groupPaymentMethods(items: unknown): PaymentMethodGroup[] {
  if (!Array.isArray(items)) return [];
  const out: PaymentMethodGroup[] = [];
  for (const it of items) {
    const raw = String((it as any)?.paymentMethodId ?? (it as any)?.paymentMethod ?? (it as any)?.cryptoCode ?? "").trim();
    if (!raw || (it as any)?.enabled === false || !/^[A-Za-z0-9_-]{1,64}$/.test(raw)) continue;
    const label = labelPaymentMethods([{ paymentMethodId: raw }])[0] ?? raw.toUpperCase();
    const group = out.find((g) => g.label === label);
    if (group) { if (!group.ids.includes(raw)) group.ids.push(raw); } else out.push({ label, ids: [raw] });
  }
  return out;
}

/** Libellés désactivés validés (au plus 50, sans doublon). */
export function cleanDisabledMethods(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new Error("btcpay_invalid_methods");
  return [...new Set(raw.map((x) => String(x).trim()).filter((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x)))].slice(0, 50);
}

/** Identifiants BTCPay à imposer à une facture (undefined = tous les moyens du magasin). */
export function allowedMethodIds(groups: PaymentMethodGroup[], disabled: string[]): string[] | undefined {
  if (!disabled.length) return undefined;
  const ids = groups.filter((g) => !disabled.includes(g.label)).flatMap((g) => g.ids);
  if (!ids.length) throw new Error("btcpay_all_methods_disabled");
  return ids;
}

export function labelPaymentMethods(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  for (const it of items) {
    const raw = String((it as any)?.paymentMethodId ?? (it as any)?.paymentMethod ?? (it as any)?.cryptoCode ?? "").trim();
    if (!raw || (it as any)?.enabled === false) continue;
    const up = raw.toUpperCase();
    let label: string;
    if (/-(LN|LNURL|LIGHTNINGNETWORK|LNURLPAY)$/.test(up)) label = "Lightning";
    else if (/STRIPE/.test(up)) label = "Stripe";
    else label = up.split(/[-_]/)[0] || up;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

/* ---------- Gestionnaire de factures BTCPay (toutes origines) ---------- */
const REMOTE_STATUSES = ["New", "Processing", "Settled", "Expired", "Invalid"] as const;
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function safeRemoteId(v: unknown, label = "invoice_id"): string {
  const s = String(v ?? "").trim();
  if (!SAFE_ID.test(s)) throw new Error(`btcpay_invalid_${label}`);
  return s;
}

/** Builds the Greenfield query string for GET /stores/{id}/invoices from bridge params. */
export function buildRemoteInvoiceQuery(p: Record<string, unknown>): string {
  const q = new URLSearchParams();
  const take = Math.min(Math.max(Math.round(Number(p["take"] ?? p["limit"])) || 50, 1), 100);
  const skip = Math.max(Math.round(Number(p["skip"] ?? p["offset"])) || 0, 0);
  q.set("take", String(take)); q.set("skip", String(skip));
  const st = p["status"];
  for (const s of (Array.isArray(st) ? st : st ? [st] : [])) {
    if ((REMOTE_STATUSES as readonly string[]).includes(String(s))) q.append("status", String(s));
  }
  if (typeof p["text_search"] === "string" && p["text_search"].trim()) q.set("textSearch", p["text_search"].trim().slice(0, 200));
  const oid = p["order_id"];
  for (const o of (Array.isArray(oid) ? oid : oid ? [oid] : [])) q.append("orderId", String(o).slice(0, 200));
  for (const [k, n] of [["start_date", "startDate"], ["end_date", "endDate"]] as const) {
    const v = p[k];
    if (v === undefined || v === null || v === "") continue;
    const sec = typeof v === "number" ? Math.round(v > 1e11 ? v / 1000 : v) : Math.round(Date.parse(String(v)) / 1000);
    if (!Number.isFinite(sec)) throw new Error(`btcpay_invalid_${k}`);
    q.set(n, String(sec));
  }
  if (p["include_archived"] === true) q.set("includeArchived", "true");
  return q.toString();
}

export type RemoteOrigin = "shop" | "external";
/** An invoice is "shop" only if it is tracked locally; metadata alone never makes it creditable. */
export function remoteOrigin(btcpayId: string, localIds: Set<string>): RemoteOrigin {
  return localIds.has(btcpayId) ? "shop" : "external";
}
