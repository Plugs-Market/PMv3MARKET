// Déclencheurs "fire-and-forget" d'auto-livraison après confirmation de paiement.
// Les fonctions de fulfillment restent hébergées côté Cloud (idempotentes).

function trigger(fnName: string, orderId: string | null | undefined): void {
  if (!orderId) return;
  try {
    const url = process.env["SUPABASE_URL"];
    const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (!url || !key) return;
    void fetch(`${url}/functions/v1/${fnName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ order_id: orderId }),
    }).catch(() => {});
  } catch {
    /* swallow */
  }
}

export function triggerBitrefillFulfill(orderId: string | null | undefined): void {
  trigger("bitrefill-fulfill", orderId);
}

export function triggerKinguinFulfill(orderId: string | null | undefined): void {
  trigger("kinguin-fulfill", orderId);
}
