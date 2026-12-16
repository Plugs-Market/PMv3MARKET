// PayPal IPN (Instant Payment Notification) handler.
// Public endpoint — PayPal posts here, we verify the postback,
// then mark the matching order as paid automatically.
//
// Setup (admin):
//   1. PayPal → Profile → Account settings → Notifications → Instant Payment Notifications
//   2. Notification URL: https://<project>.supabase.co/functions/v1/paypal-ipn
//   3. Receive IPN messages = ON
//
// The sender just needs to put the note "PM-XXXXXXXX" when paying.
// PayPal forwards that note as the `memo` field in the IPN payload.

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env["SUPABASE_URL"]!;
const SERVICE_KEY = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function normalizeEmail(e: string | null): string {
  return String(e || "").trim().toLowerCase();
}

function normalizeTxId(s: string | null): string {
  return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function extractOrderIdPrefix(memo: string | null, custom: string | null): string | null {
  const candidates = [memo, custom];
  for (const c of candidates) {
    if (!c) continue;
    // Match PM- followed by 8 alphanumeric (allow hex chars from uuid prefix)
    const m = String(c).toUpperCase().match(/PM-([A-F0-9]{8})/);
    if (m) return m[1].toLowerCase();
  }
  return null;
}

export async function handlePaypalIpn(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // We accept POST from PayPal (form-urlencoded) and GET only for health probe.
  if (req.method === "GET") {
    return new Response("paypal-ipn ok", { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405, headers: corsHeaders });
  }

  const supabase = createClient<any>(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false },
  });

  let rawBody = "";
  let payloadObj: Record<string, string> = {};
  let sourceIp =
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "";

  try {
    rawBody = await req.text();
    const params = new URLSearchParams(rawBody);
    params.forEach((v, k) => { payloadObj[k] = v; });
  } catch (e) {
    console.error("[paypal-ipn] body parse error", e);
    // Still 200 — never make PayPal retry on our parse error.
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Determine sandbox vs live from settings (so we postback to the right host)
  const { data: settings } = await supabase
    .from("paypal_ff_settings")
    .select("paypal_email, sandbox, is_active")
    .eq("id", 1)
    .maybeSingle();

  // Le mode test vient UNIQUEMENT des réglages de la boutique, jamais du message reçu :
  // un message de test (test_ipn=1) est validé par le bac à sable PayPal, ouvert à tous,
  // donc refusé d'emblée quand la boutique est en mode réel.
  const isSandbox = !!settings?.sandbox;
  if (!isSandbox && payloadObj.test_ipn === "1") {
    await supabase.from("paypal_ipn_logs").insert({
      txn_id: payloadObj.txn_id || null,
      raw_payload: payloadObj,
      source_ip: sourceIp || null,
      verification_result: "rejected",
      reason: "sandbox_ipn_in_live_mode",
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }
  const verifyHost = isSandbox
    ? "https://ipnpb.sandbox.paypal.com/cgi-bin/webscr"
    : "https://ipnpb.paypal.com/cgi-bin/webscr";

  // Step 1: postback to PayPal for verification.
  let postbackResult = "POSTBACK_FAILED";
  try {
    const verifyResp = await fetch(verifyHost, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "PlugsMarket-IPN-Verifier",
      },
      body: `cmd=_notify-validate&${rawBody}`,
    });
    postbackResult = (await verifyResp.text()).trim();
  } catch (e) {
    console.error("[paypal-ipn] postback error", e);
  }

  const txnId = payloadObj.txn_id || null;
  const normTxn = normalizeTxId(txnId);
  const payerEmail = normalizeEmail(payloadObj.payer_email || null);
  const receiverEmail = normalizeEmail(payloadObj.receiver_email || payloadObj.business || null);
  const mcGross = payloadObj.mc_gross ? Number(payloadObj.mc_gross) : null;
  const mcCurrency = payloadObj.mc_currency || null;
  const paymentStatus = payloadObj.payment_status || null;
  const txnType = payloadObj.txn_type || null;
  const memo = payloadObj.memo || null;
  const custom = payloadObj.custom || null;
  const paymentDate = payloadObj.payment_date || null;

  const logBase: Record<string, unknown> = {
    txn_id: txnId,
    normalized_txn_id: normTxn || null,
    parent_txn_id: payloadObj.parent_txn_id || null,
    payer_email: payerEmail || null,
    receiver_email: receiverEmail || null,
    mc_gross: mcGross,
    mc_currency: mcCurrency,
    payment_status: paymentStatus,
    txn_type: txnType,
    memo,
    custom,
    payment_date: paymentDate,
    raw_payload: payloadObj,
    source_ip: sourceIp || null,
  };

  // If PayPal rejected the postback, abort.
  if (postbackResult !== "VERIFIED") {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      verification_result: "rejected",
      reason: `postback=${postbackResult}`,
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Only react to Completed payments.
  if (paymentStatus !== "Completed") {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      verification_result: "ignored",
      reason: `payment_status=${paymentStatus}`,
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Validate receiver
  const expectedEmail = normalizeEmail(settings?.paypal_email || null);
  if (!expectedEmail || receiverEmail !== expectedEmail) {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      verification_result: "rejected",
      reason: `receiver_mismatch expected=${expectedEmail} got=${receiverEmail}`,
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  if (!normTxn || normTxn.length < 8) {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      verification_result: "rejected",
      reason: "missing_or_invalid_txn_id",
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Match the order: by memo "PM-XXXXXXXX", fallback to amount+pending+user_email later if needed.
  const orderIdPrefix = extractOrderIdPrefix(memo, custom);

  let matchedOrder: any = null;
  if (orderIdPrefix) {
    // PostgREST ne supporte pas fiablement le cast ::text sur UUID dans un ilike.
    // On récupère les commandes PayPal F&F candidates et on filtre côté JS.
    const { data: orders } = await supabase
      .from("orders")
      .select("id, user_id, total, status, payment_method")
      .eq("payment_method", "paypal_ff")
      .in("status", ["en_attente", "payee", "livree"])
      .order("created_at", { ascending: false })
      .limit(500);
    const prefix = orderIdPrefix.toLowerCase();
    const candidates = (orders || []).filter((o: any) =>
      String(o.id).toLowerCase().startsWith(prefix)
    );
    if (candidates.length === 1) matchedOrder = candidates[0];
  }

  if (!matchedOrder) {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      verification_result: "unmatched",
      reason: orderIdPrefix
        ? `no_order_for_prefix=${orderIdPrefix}`
        : "no_PM_reference_in_memo_or_custom",
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  if (matchedOrder.payment_method !== "paypal_ff") {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      matched_order_id: matchedOrder.id,
      verification_result: "rejected",
      reason: `order_payment_method=${matchedOrder.payment_method}`,
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Validate currency and amount
  if (mcCurrency && mcCurrency.toUpperCase() !== "EUR") {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      matched_order_id: matchedOrder.id,
      verification_result: "rejected",
      reason: `currency=${mcCurrency}`,
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  if (mcGross == null || mcGross + 0.01 < Number(matchedOrder.total)) {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      matched_order_id: matchedOrder.id,
      verification_result: "rejected",
      reason: `amount_too_low gross=${mcGross} expected>=${matchedOrder.total}`,
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Already paid?
  if (matchedOrder.status === "payee" || matchedOrder.status === "livree") {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      matched_order_id: matchedOrder.id,
      verification_result: "duplicate",
      reason: `order_already_${matchedOrder.status}`,
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Reserve the transaction id globally.
  const { data: reserved } = await supabase.rpc("reserve_paypal_ff_transaction_id", {
    _transaction_id: normTxn,
    _order_id: matchedOrder.id,
    _user_id: matchedOrder.user_id,
    _amount_eur: mcGross,
    _source: "paypal-ipn",
  });

  if (!reserved) {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      matched_order_id: matchedOrder.id,
      verification_result: "rejected",
      reason: "txn_id_already_used",
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Mark order paid.
  const { error: updErr } = await supabase
    .from("orders")
    .update({
      status: "payee",
      paypal_ff_transaction_id: normTxn,
      paypal_ff_payer_email: payerEmail || null,
      paypal_ff_verified_at: new Date().toISOString(),
      paypal_ff_verified_via: "ipn",
    })
    .eq("id", matchedOrder.id)
    .eq("status", "en_attente");

  if (updErr) {
    await supabase.from("paypal_ipn_logs").insert({
      ...logBase,
      matched_order_id: matchedOrder.id,
      verification_result: "error",
      reason: `update_failed=${updErr.message}`,
    });
    return new Response("OK", { status: 200, headers: corsHeaders });
  }

  // Log attempt as approved
  await supabase.from("paypal_ff_payment_attempts").insert({
    order_id: matchedOrder.id,
    user_id: matchedOrder.user_id,
    transaction_id: txnId,
    normalized_transaction_id: normTxn,
    payer_email: payerEmail || null,
    payer_name: null,
    amount_eur: mcGross,
    status: "approved",
    reason: "ipn_auto",
  });

  await supabase.from("paypal_ipn_logs").insert({
    ...logBase,
    matched_order_id: matchedOrder.id,
    verification_result: "approved",
    reason: "order_marked_payee",
  });

  return new Response("OK", { status: 200, headers: corsHeaders });
}
