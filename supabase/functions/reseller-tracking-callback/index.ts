// Rappel public appelé par la boutique FOURNISSEUR dès qu'elle publie ou modifie
// le suivi de colis d'une commande qui lui a été transmise.
//
// Auth : secret partagé généré lors de la transmission de la commande
// (reseller_order_forwards.callback_secret). Aucune donnée n'est exposée.
//
// Effet : met à jour le suivi côté Achats puis transmet automatiquement le
// numéro de suivi au client dans son ticket support (création ET modification).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { deliverTrackingToTicket } from "../_shared/reseller-ticket.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    const orderRef = String(body?.order_ref || body?.remote_order_ref || "");
    const secret = String(body?.secret || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderRef) || secret.length < 16 || secret.length > 200) {
      return json({ error: "Paramètres invalides" }, 400);
    }

    const { data: fwd } = await supabase
      .from("reseller_order_forwards")
      .select("id, order_id, source_id, callback_secret")
      .eq("order_id", orderRef)
      .not("callback_secret", "is", null)
      .maybeSingle();

    if (!fwd?.callback_secret || !timingSafeEqual(String(fwd.callback_secret), secret)) {
      return json({ error: "Rappel refusé" }, 403);
    }

    const tracking = typeof body?.tracking_number === "string"
      ? body.tracking_number.trim().slice(0, 120) || null
      : null;
    const message = typeof body?.tracking_message === "string"
      ? body.tracking_message.trim().slice(0, 2000) || null
      : null;

    const now = new Date().toISOString();
    await supabase
      .from("reseller_order_forwards")
      .update({
        tracking_number: tracking,
        tracking_message: message,
        tracking_received_at: tracking || message ? now : null,
        updated_at: now,
      })
      .eq("id", fwd.id);

    const delivery = await deliverTrackingToTicket(supabase, {
      orderId: fwd.order_id as string,
      sourceId: fwd.source_id as string,
    });

    return json({ success: true, ticket_sent: delivery.sent, detail: delivery.reason ?? null });
  } catch (e) {
    console.error("[reseller-tracking-callback]", e);
    return json({ error: "Erreur interne" }, 500);
  }
});
