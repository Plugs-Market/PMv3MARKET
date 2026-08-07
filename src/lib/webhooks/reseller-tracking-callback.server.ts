// Rappel public appelé par la boutique FOURNISSEUR dès qu'elle publie ou modifie
// le suivi de colis d'une commande qui lui a été transmise.
//
// Auth : secret partagé généré lors de la transmission de la commande
// (reseller_order_forwards.callback_secret). Aucune donnée n'est exposée.
//
// Effet : met à jour le suivi côté Achats puis transmet automatiquement le
// numéro de suivi au client dans son ticket support (création ET modification).

import { createClient } from "@supabase/supabase-js";
import { deliverTrackingToTicket } from "@/lib/server/reseller-ticket.server";
import {
  checkRateLimit,
  cleanRef,
  cleanStatus,
  cleanText,
  clientIp,
  timingSafeEqualStr,
} from "@/lib/server/reseller-guard.server";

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

export async function handleResellerTrackingCallback(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  try {
    const supabase = createClient<any>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
    );

    const ip = clientIp(req);
    // Anti brute-force sur le secret de rappel.
    if (!(await checkRateLimit(supabase, `reseller-cb:ip:${ip}`, 120, 60))) {
      return json({ error: "Trop de requêtes" }, 429);
    }

    const body = await req.json().catch(() => ({}));
    const orderRef = String(body?.order_ref || body?.remote_order_ref || "");
    const secret = String(body?.secret || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderRef) || secret.length < 16 || secret.length > 200) {
      await checkRateLimit(supabase, `reseller-cb:bad:${ip}`, 15, 300);
      return json({ error: "Paramètres invalides" }, 400);
    }

    // La commande peut être transmise à plusieurs fournisseurs : on scope aussi
    // par source quand elle est fournie, et on vérifie chaque secret en temps
    // constant plutôt que de se fier à une seule ligne.
    const sourceId = cleanRef(body?.source_id, 40);
    let q = supabase
      .from("reseller_order_forwards")
      .select("id, order_id, source_id, callback_secret, status")
      .eq("order_id", orderRef)
      .not("callback_secret", "is", null);
    if (sourceId && /^[0-9a-f-]{36}$/i.test(sourceId)) q = q.eq("source_id", sourceId);
    const { data: rows } = await q.limit(10);

    const fwd = (rows || []).find(
      (r: any) => r.callback_secret && timingSafeEqualStr(String(r.callback_secret), secret),
    );

    if (!fwd) {
      if (!(await checkRateLimit(supabase, `reseller-cb:bad:${ip}`, 15, 300))) {
        return json({ error: "Trop de tentatives refusées" }, 429);
      }
      return json({ error: "Rappel refusé" }, 403);
    }

    // Seule une commande réellement transmise à ce fournisseur peut être mise à jour.
    if (fwd.status && !["sent", "failed"].includes(String(fwd.status))) {
      return json({ error: "Transmission non active pour cette commande" }, 409);
    }

    // Nettoyage strict du contenu inter-boutique (aucun HTML ne peut transiter).
    const tracking = cleanRef(body?.tracking_number, 120);
    const message = cleanText(body?.tracking_message, 2000);
    const _fulfillment = cleanStatus(body?.fulfillment_status, 32);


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

    const delivery = await deliverTrackingToTicket(supabase as any, {
      orderId: fwd.order_id as string,
      sourceId: fwd.source_id as string,
    });

    return json({ success: true, ticket_sent: delivery.sent, detail: delivery.reason ?? null });
  } catch (e) {
    console.error("[reseller-tracking-callback]", e);
    return json({ error: "Erreur interne" }, 500);
  }
}
