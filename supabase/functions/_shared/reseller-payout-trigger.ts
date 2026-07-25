// Fire-and-forget trigger for reseller supplier auto-payouts once an order is
// marked as delivered. The payout function is idempotent (one payout row per
// order + supplier, locked before sending).
export function triggerResellerPayout(orderId: string | null | undefined): void {
  if (!orderId) return;
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return;
    fetch(`${url}/functions/v1/reseller-payout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
      body: JSON.stringify({ action: "process", order_id: orderId }),
    }).catch(() => {});
  } catch { /* swallow */ }
}
