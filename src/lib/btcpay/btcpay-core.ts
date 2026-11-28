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
