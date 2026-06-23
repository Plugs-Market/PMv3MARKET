// Fire-and-forget trigger for Bitrefill auto-fulfillment after an order is paid.
// Safe to call from any payment-confirmation path: the fulfill function is
// idempotent (skips order_items that already have a bitrefill_invoice_id).
export function triggerBitrefillFulfill(orderId: string | null | undefined): void {
  if (!orderId) return;
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return;
    fetch(`${url}/functions/v1/bitrefill-fulfill`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
      body: JSON.stringify({ order_id: orderId }),
    }).catch(() => {});
  } catch { /* swallow */ }
}
