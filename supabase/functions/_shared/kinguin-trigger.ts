// Fire-and-forget trigger for Kinguin auto-fulfillment after an order is paid.
// Safe to call from any payment-confirmation path: the fulfill function is
// idempotent (skips order_items that already have a kinguin_order_id).
export function triggerKinguinFulfill(orderId: string | null | undefined): void {
  if (!orderId) return;
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return;
    fetch(`${url}/functions/v1/kinguin-fulfill`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
      body: JSON.stringify({ order_id: orderId }),
    }).catch(() => {});
  } catch { /* swallow */ }
}
