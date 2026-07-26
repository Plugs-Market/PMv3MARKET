// Envoi (idempotent) du suivi de colis reçu d'un fournisseur revendeur
// vers le ticket support du client final.
//
// - Un message n'est envoyé que si le contenu du suivi a changé depuis le
//   dernier envoi (empreinte stockée dans reseller_order_forwards.ticket_tracking_hash).
// - Le message privé du revendeur (tracking_message) n'est JAMAIS transmis au client.
import { cleanRef } from "./reseller-guard.ts";

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { encryptAES } from "./aes.ts";

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type DeliverResult = {
  sent: boolean;
  reason?: string;
  ticket_id?: string;
  sent_at?: string;
};

export async function deliverTrackingToTicket(
  supabase: SupabaseClient,
  opts: { orderId: string; sourceId: string; senderId?: string | null; force?: boolean },
): Promise<DeliverResult> {
  const { orderId, sourceId, senderId = null, force = false } = opts;

  const { data: fwd } = await supabase
    .from("reseller_order_forwards")
    .select("id, tracking_number, auto_ticket, ticket_tracking_hash, sent_by")
    .eq("order_id", orderId)
    .eq("source_id", sourceId)
    .maybeSingle();

  if (!fwd) return { sent: false, reason: "Transmission introuvable" };
  if (!fwd.tracking_number) return { sent: false, reason: "Aucun numéro de suivi reçu du revendeur" };
  if (!force && fwd.auto_ticket === false) return { sent: false, reason: "Envoi automatique désactivé" };

  // Seul le numéro de suivi est transmis au client.
  // Défense en profondeur : le suivi vient d'une boutique tierce, on le
  // re-nettoie avant de le publier dans le ticket du client.
  const trackingRef = cleanRef(fwd.tracking_number, 120);
  if (!trackingRef) return { sent: false, reason: "Numéro de suivi invalide" };
  const content = ["📦 Suivi de votre commande", `Numéro de suivi : ${trackingRef}`].join("\n");
  const hash = await sha256Hex(content);
  if (!force && fwd.ticket_tracking_hash === hash) {
    return { sent: false, reason: "Suivi déjà envoyé au client" };
  }

  const { data: order } = await supabase
    .from("orders")
    .select("id, user_id, status")
    .eq("id", orderId)
    .maybeSingle();
  if (!order?.user_id) return { sent: false, reason: "Commande sans compte client" };

  // Commande terminée : inutile de continuer à pousser le suivi au client.
  if (!force && ["livree", "annulee"].includes(String(order.status || "").toLowerCase())) {
    return { sent: false, reason: "Commande terminée : suivi non renvoyé" };
  }

  let ticketId: string;
  const { data: ticket } = await supabase
    .from("support_tickets")
    .select("id, status")
    .eq("order_id", orderId)
    .maybeSingle();
  if (ticket) {
    if (!force && ["closed", "resolved", "fermé", "ferme"].includes(String(ticket.status || "").toLowerCase())) {
      return { sent: false, reason: "Ticket clôturé : suivi non renvoyé" };
    }
    ticketId = ticket.id as string;
  } else {
    const { data: created, error: tErr } = await supabase
      .from("support_tickets")
      .insert({ order_id: orderId, user_id: order.user_id, status: "open" })
      .select("id")
      .single();
    if (tErr) return { sent: false, reason: tErr.message };
    ticketId = created.id as string;
  }

  // ticket_messages.sender_id est NOT NULL : sur un envoi automatique (callback
  // fournisseur) il n'y a pas d'admin appelant, on retombe sur un compte admin.
  let sender: string | null = senderId || (fwd.sent_by as string | null) || null;
  if (!sender) {
    const { data: adminUser } = await supabase
      .from("app_users")
      .select("id")
      .contains("grades", ["Admin"])
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    sender = (adminUser?.id as string | undefined) ?? null;
  }
  if (!sender) sender = order.user_id as string;

  const { error: mErr } = await supabase.from("ticket_messages").insert({
    ticket_id: ticketId,
    sender_id: sender,
    sender_type: "admin",
    encrypted_content: await encryptAES(content),
  });
  if (mErr) return { sent: false, reason: mErr.message };

  const now = new Date().toISOString();
  await supabase
    .from("support_tickets")
    .update({ status: "replied", updated_at: now })
    .eq("id", ticketId);
  await supabase
    .from("reseller_order_forwards")
    .update({ ticket_sent_at: now, ticket_tracking_hash: hash, updated_at: now })
    .eq("id", fwd.id);

  return { sent: true, ticket_id: ticketId, sent_at: now };
}
