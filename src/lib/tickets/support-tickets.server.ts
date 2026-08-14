/**
 * Tickets support (server-only) — port fidèle de l'edge function `support-tickets`.
 * Toutes les fonctions exigent un session token valide ; les actions admin
 * vérifient `grade === "Admin"`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { decryptAES, encryptAES } from "@/lib/crypto/aes.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";
import { notifyTicketStaff, notifyUser } from "@/lib/server/notify-telegram.server";

const db = () => supabaseAdmin as any;

export class TicketError extends Error {}

export interface TicketUser {
  id: string;
  username: string;
  grade: string | null;
}

export async function requireTicketUser(token: unknown): Promise<{ user: TicketUser; isAdmin: boolean }> {
  if (!token || typeof token !== "string") throw new TicketError("Non authentifié");
  // Pont de pilotage à distance : requête déjà authentifiée par signature HMAC.
  const { isBridgeActor, bridgeAdminId } = await import("@/lib/server/bridge-actor.server");
  if (isBridgeActor(token)) {
    const id = (await bridgeAdminId()) ?? "bridge";
    return { user: { id, username: "Support", grade: "Admin" }, isAdmin: true };
  }
  const { data: session } = await db()
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [await hashSessionToken(token), await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) throw new TicketError("Non authentifié");
  const { data: user } = await db()
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user) throw new TicketError("Non authentifié");
  return { user: user as TicketUser, isAdmin: user.grade === "Admin" };
}

async function isParticipant(ticketId: string, userId: string): Promise<boolean> {
  const { data } = await db()
    .from("ticket_participants")
    .select("id")
    .eq("ticket_id", ticketId)
    .eq("user_id", userId)
    .maybeSingle();
  return !!data;
}

async function canAccessOrder(orderId: string, userId: string): Promise<boolean> {
  const { data: ticket } = await db().from("support_tickets").select("id").eq("order_id", orderId).maybeSingle();
  if (!ticket) return false;
  return await isParticipant(ticket.id, userId);
}

/* ------------------------------------------------------------------ */
/* Utilisateur                                                         */
/* ------------------------------------------------------------------ */

export async function createTicket(token: unknown, orderId: string) {
  const { user } = await requireTicketUser(token);
  if (!orderId) return { success: false, error: "ID commande manquant" };

  const { data: order } = await db().from("orders").select("id, user_id, status").eq("id", orderId).maybeSingle();
  if (!order || order.user_id !== user.id) return { success: false, error: "Commande introuvable" };
  if (order.status === "en_attente") {
    return {
      success: false,
      error: "Cette commande n'est pas encore payée. Finalisez le paiement avant d'ouvrir un ticket.",
    };
  }

  const { data: existing } = await db().from("support_tickets").select("id").eq("order_id", orderId).maybeSingle();
  if (existing) return { success: true, ticket_id: existing.id };

  if (order.status === "annulee") {
    return {
      success: false,
      error: "Cette commande est annulée. Aucun nouveau ticket ne peut être ouvert.",
    };
  }


  const { data: ticket, error } = await db()
    .from("support_tickets")
    .insert({ order_id: orderId, user_id: user.id })
    .select("id")
    .single();
  if (error) throw error;
  return { success: true, ticket_id: ticket.id };
}

export async function getTicket(token: unknown, orderId: string) {
  const { user, isAdmin } = await requireTicketUser(token);
  if (!orderId) return { success: false, error: "ID commande manquant" };

  const { data: ticketRow } = await db()
    .from("support_tickets")
    .select("id, status, created_at, user_id")
    .eq("order_id", orderId)
    .maybeSingle();

  let ticket: { id: string; status: string; created_at: string } | null = null;
  if (ticketRow) {
    const allowed = isAdmin || ticketRow.user_id === user.id || (await isParticipant(ticketRow.id, user.id));
    if (!allowed) return { success: false, access_denied: true, error: "Accès refusé" };
    ticket = { id: ticketRow.id, status: ticketRow.status, created_at: ticketRow.created_at };
  }

  let hasMeetup = false;
  const { data: orderItems } = await db()
    .from("order_items")
    .select("product_id, selected_product_type")
    .eq("order_id", orderId);
  if (orderItems && orderItems.length > 0) {
    hasMeetup = orderItems.some((oi: any) => {
      const t = (oi.selected_product_type || "").trim();
      return t === "MEET-UP" || t === "LIVRAISON";
    });
    if (!hasMeetup) {
      const missingIds = [
        ...new Set(orderItems.filter((oi: any) => !oi.selected_product_type).map((oi: any) => oi.product_id)),
      ];
      if (missingIds.length > 0) {
        const { data: products } = await db().from("products").select("id, product_type").in("id", missingIds);
        hasMeetup = (products || []).some((p: any) => {
          const pt = p.product_type || "";
          return (
            pt === "MEET-UP" ||
            pt === "LIVRAISON" ||
            pt
              .split(",")
              .map((s: string) => s.trim())
              .some((t: string) => t === "MEET-UP" || t === "LIVRAISON")
          );
        });
      }
    }
  }

  const { data: currentUser } = await db().from("app_users").select("is_verified").eq("id", user.id).maybeSingle();
  return { success: true, ticket, has_meetup: hasMeetup, is_verified: currentUser?.is_verified || false };
}

export async function getOrderDetails(token: unknown, orderId: string) {
  const { user, isAdmin } = await requireTicketUser(token);
  if (!orderId) return { success: false, error: "ID commande manquant" };

  const { data: order } = await db()
    .from("orders")
    .select("id, user_id, total, status, created_at, payment_method")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return { success: false, error: "Commande introuvable" };
  if (!isAdmin && order.user_id !== user.id && !(await canAccessOrder(orderId, user.id))) {
    return { success: false, error: "Accès refusé" };
  }

  const { data: items } = await db()
    .from("order_items")
    .select(
      "id, product_id, product_name, variant_label, quantity, price, bitrefill_status, bitrefill_invoice_id, kinguin_status, kinguin_order_id, kinguin_delivery",
    )
    .eq("order_id", orderId)
    .order("created_at", { ascending: true });

  let orderType = "Commande";
  const shippingItem = (items || []).find(
    (it: any) => typeof it.product_name === "string" && it.product_name.startsWith("Livraison:"),
  );
  if (order.payment_method === "meetup") orderType = "Meetup";
  else if (shippingItem) orderType = `Envoi postal — ${String(shippingItem.product_name).replace(/^Livraison:\s*/, "").trim()}`;
  else orderType = "Services";

  let hasBitrefillFailed = false;
  let hasBitrefillItems = false;
  let hasBitrefillDelivery = false;
  let hasKinguinItems = false;
  let hasKinguinDelivery = false;
  let hasKinguinFailed = false;
  const productIds = Array.from(new Set((items || []).map((it: any) => it.product_id).filter(Boolean)));
  if (productIds.length > 0) {
    const { data: prods } = await db()
      .from("products")
      .select("id, bitrefill_product_id, kinguin_product_id")
      .in("id", productIds);
    const bitrefillSet = new Set((prods || []).filter((p: any) => p.bitrefill_product_id).map((p: any) => p.id));
    const kinguinSet = new Set((prods || []).filter((p: any) => p.kinguin_product_id).map((p: any) => p.id));
    const { data: kVars } = await db()
      .from("product_variants")
      .select("product_id")
      .in("product_id", productIds)
      .not("kinguin_product_id", "is", null);
    for (const v of kVars || []) kinguinSet.add((v as any).product_id);

    hasBitrefillItems = (items || []).some((it: any) => bitrefillSet.has(it.product_id));
    hasBitrefillDelivery = (items || []).some(
      (it: any) =>
        bitrefillSet.has(it.product_id) &&
        !!it.bitrefill_invoice_id &&
        (it.bitrefill_status === "complete" || it.bitrefill_status === "delivered"),
    );
    hasBitrefillFailed = (items || []).some(
      (it: any) =>
        bitrefillSet.has(it.product_id) &&
        (it.bitrefill_status === "failed" ||
          (!it.bitrefill_invoice_id && it.bitrefill_status !== "complete" && it.bitrefill_status !== "delivered")),
    );
    hasKinguinItems = (items || []).some((it: any) => kinguinSet.has(it.product_id));
    hasKinguinDelivery = (items || []).some(
      (it: any) =>
        kinguinSet.has(it.product_id) &&
        !!it.kinguin_delivery &&
        (it.kinguin_status === "delivered" || it.kinguin_status === "complete"),
    );
    hasKinguinFailed = (items || []).some(
      (it: any) =>
        kinguinSet.has(it.product_id) &&
        (it.kinguin_status === "failed" ||
          (!it.kinguin_order_id && it.kinguin_status !== "delivered" && it.kinguin_status !== "complete")),
    );
  }

  const { data: shippingFields } = await db()
    .from("order_shipping_fields")
    .select("field_label, encrypted_value")
    .eq("order_id", orderId);

  const methodFieldByLabel: Record<string, any> = {};
  if (shippingItem) {
    const shippingTitle = String(shippingItem.product_name).replace(/^Livraison:\s*/, "").trim();
    const { data: sm } = await db().from("shipping_methods").select("form_fields").eq("title", shippingTitle).maybeSingle();
    const formFields = Array.isArray((sm as any)?.form_fields) ? (sm as any).form_fields : [];
    for (const f of formFields) if (f && typeof f.label === "string") methodFieldByLabel[f.label] = f;
  }

  const decryptedShipping = await Promise.all(
    (shippingFields || []).map(async (f: any) => {
      const meta = methodFieldByLabel[f.field_label] || {};
      return {
        label: f.field_label,
        value: await decryptAES(f.encrypted_value),
        type: typeof meta.type === "string" ? meta.type : "text",
        placeholder: typeof meta.placeholder === "string" ? meta.placeholder : "",
        required: !!meta.required,
      };
    }),
  );

  return {
    success: true,
    order: {
      id: order.id,
      total: order.total,
      status: order.status,
      created_at: order.created_at,
      payment_method: order.payment_method,
      order_type: orderType,
      items: items || [],
      shipping: decryptedShipping,
      has_bitrefill_items: hasBitrefillItems,
      has_bitrefill_delivery: hasBitrefillDelivery,
      has_bitrefill_failed: hasBitrefillFailed,
      has_kinguin_items: hasKinguinItems,
      has_kinguin_delivery: hasKinguinDelivery,
      has_kinguin_failed: hasKinguinFailed,
    },
  };
}

export async function updateShippingFields(token: unknown, orderId: string, fields: Array<{ label: string; value: string }>) {
  const { user, isAdmin } = await requireTicketUser(token);
  if (!orderId || !Array.isArray(fields)) return { success: false, error: "Paramètres manquants" };

  const { data: order } = await db().from("orders").select("id, user_id, status").eq("id", orderId).maybeSingle();
  if (!order) return { success: false, error: "Commande introuvable" };
  if (!isAdmin && order.user_id !== user.id) return { success: false, error: "Accès refusé" };
  if (!isAdmin && (order.status === "livree" || order.status === "annulee")) {
    return { success: false, error: "Cette commande ne peut plus être modifiée" };
  }

  const { data: existing } = await db()
    .from("order_shipping_fields")
    .select("id, field_label")
    .eq("order_id", orderId);

  const byLabel: Record<string, string> = {};
  for (const f of fields) {
    if (!f || typeof f.label !== "string" || typeof f.value !== "string") continue;
    const v = f.value.trim().slice(0, 500);
    if (!v) continue;
    byLabel[f.label] = v;
  }

  for (const row of existing || []) {
    const newVal = byLabel[(row as any).field_label];
    if (newVal === undefined) continue;
    await db()
      .from("order_shipping_fields")
      .update({ encrypted_value: await encryptAES(newVal) })
      .eq("id", (row as any).id);
  }

  const { data: refreshed } = await db()
    .from("order_shipping_fields")
    .select("field_label, encrypted_value")
    .eq("order_id", orderId);
  const shipping = await Promise.all(
    (refreshed || []).map(async (f: any) => ({ label: f.field_label, value: await decryptAES(f.encrypted_value) })),
  );
  return { success: true, shipping };
}

/**
 * Les pièces jointes restent stockées dans le contenu au format historique
 * `[IMAGE]<url>` (une par message). On les expose aussi en tableau structuré.
 */
export function extractAttachments(content: string): { url: string; name: string; content_type: string }[] {
  const out: { url: string; name: string; content_type: string }[] = [];
  for (const line of String(content || "").split("\n")) {
    const t = line.trim();
    if (!t.startsWith("[IMAGE]")) continue;
    const url = t.slice(7).trim();
    if (!url) continue;
    const clean = url.split("?")[0];
    const name = decodeURIComponent(clean.split("/").pop() || "piece-jointe");
    const ext = (name.split(".").pop() || "").toLowerCase();
    const content_type =
      ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
    out.push({ url, name, content_type });
  }
  return out;
}

export async function getMessages(token: unknown, ticketId: string) {
  const { user, isAdmin } = await requireTicketUser(token);
  if (!ticketId) return { success: false, error: "ID ticket manquant" };

  const { data: ticket } = await db().from("support_tickets").select("id, user_id").eq("id", ticketId).maybeSingle();
  if (!ticket) return { success: false, error: "Ticket introuvable" };
  if (!isAdmin && ticket.user_id !== user.id && !(await isParticipant(ticket.id, user.id))) {
    return { success: false, error: "Accès refusé" };
  }

  const { data: messages, error } = await db()
    .from("ticket_messages")
    .select("id, sender_id, sender_type, encrypted_content, created_at, edited_at")
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: true });
  if (error) throw error;

  const senderIds = Array.from(new Set((messages || []).map((m: any) => m.sender_id).filter(Boolean)));
  const nameById = new Map<string, string>();
  if (senderIds.length > 0) {
    const { data: users } = await db().from("app_users").select("id, username").in("id", senderIds);
    for (const u of users || []) nameById.set(u.id, u.username);
  }

  const decrypted = await Promise.all(
    (messages || []).map(async (m: any) => {
      let content = await decryptAES(m.encrypted_content);
      if (content.startsWith("[IMAGE]")) {
        const match = content.slice(7).match(/ticket-attachments\/([^?]+)/);
        if (match) {
          const { data: signedData } = await db().storage
            .from("ticket-attachments")
            .createSignedUrl(match[1], 60 * 60 * 24 * 365);
          if (signedData?.signedUrl) content = `[IMAGE]${signedData.signedUrl}`;
        }
      }
      const role = m.sender_type === "admin" ? "admin" : m.sender_id === ticket.user_id ? "buyer" : "support";
      let label: string;
      if (role === "admin") label = "Admin";
      else if (role === "buyer") label = nameById.get(m.sender_id) || "Acheteur";
      else label = isAdmin ? `${nameById.get(m.sender_id) || "Support"} (Support)` : "Utilisateur support";
      return {
        id: m.id,
        attachments: extractAttachments(content),
        sender_id: m.sender_id,
        sender_type: m.sender_type,
        sender_role: role,
        sender_label: label,
        is_me: m.sender_id === user.id,
        content,
        created_at: m.created_at,
        edited_at: m.edited_at,
      };
    }),
  );

  return { success: true, messages: decrypted };
}

export async function sendMessage(
  token: unknown,
  ticketId: string,
  content: string,
  attachments: { url: string; name?: string; content_type?: string }[] = [],
) {
  const { user, isAdmin } = await requireTicketUser(token);
  const files = (Array.isArray(attachments) ? attachments : [])
    .filter((a) => a && typeof a.url === "string" && /^https?:\/\//i.test(a.url));
  const text = (content || "").trim();
  if (!ticketId || (!text && files.length === 0)) return { success: false, error: "Message vide" };

  const { data: ticket } = await db()
    .from("support_tickets")
    .select("id, user_id, status, order_id")
    .eq("id", ticketId)
    .maybeSingle();
  if (!ticket) return { success: false, error: "Ticket introuvable" };
  if (!isAdmin && ticket.user_id !== user.id && !(await isParticipant(ticket.id, user.id))) {
    return { success: false, error: "Accès refusé" };
  }
  if (ticket.status === "closed") return { success: false, error: "Ticket fermé" };

  const rows: { ticket_id: string; sender_id: string; sender_type: string; encrypted_content: string }[] = [];
  const senderType = isAdmin ? "admin" : "user";
  if (text) {
    rows.push({ ticket_id: ticketId, sender_id: user.id, sender_type: senderType, encrypted_content: await encryptAES(text) });
  }
  for (const f of files) {
    rows.push({
      ticket_id: ticketId,
      sender_id: user.id,
      sender_type: senderType,
      encrypted_content: await encryptAES(`[IMAGE]${f.url}`),
    });
  }
  const { error } = await db().from("ticket_messages").insert(rows);
  if (error) throw error;

  const isBuyer = ticket.user_id === user.id;
  const base = siteBaseUrl();

  if (!isBuyer) {
    if (ticket.status === "open") {
      await db()
        .from("support_tickets")
        .update({ status: "replied", updated_at: new Date().toISOString() })
        .eq("id", ticketId);
    }
    void notifyUser(
      ticket.user_id,
      "ticket_admin_reply",
      { ticket_id: String(ticketId).slice(0, 8), order_id: ticket.order_id || "" },
      { text: "🎫 Voir le ticket", url: `${base}/?tab=contact&orders=1&ticket=${ticket.order_id}` },
    );
  } else {
    if (ticket.status === "replied") {
      await db()
        .from("support_tickets")
        .update({ status: "open", updated_at: new Date().toISOString() })
        .eq("id", ticketId);
    }
    const orderId = ticket.order_id || "";
    void notifyTicketStaff(
      "ticket_user_reply",
      ticketId,
      { username: user.username, ticket_id: ticketId, order_id: orderId, message_preview: (text || "📎 Pièce jointe").slice(0, 200) },
      { text: "🎫 Ouvrir le ticket", url: `${base}/?admin=tickets&ticket=${orderId}` },
      [user.id],
      { text: "🎫 Ouvrir le ticket", url: `${base}/?tab=contact&orders=1&ticket=${orderId}` },
    );
  }

  return { success: true };
}

export async function uploadTicketImage(
  token: unknown,
  ticketId: string,
  file: { name: string; type: string; size: number; bytes: ArrayBuffer },
) {
  const { user, isAdmin } = await requireTicketUser(token);
  if (!ticketId || !file) return { success: false, error: "Fichier ou ticket manquant" };

  const { data: ticket } = await db().from("support_tickets").select("id, user_id, status").eq("id", ticketId).maybeSingle();
  if (!ticket) return { success: false, error: "Ticket introuvable" };
  if (!isAdmin && ticket.user_id !== user.id && !(await isParticipant(ticket.id, user.id))) {
    return { success: false, error: "Accès refusé" };
  }
  if (ticket.status === "closed") return { success: false, error: "Ticket fermé" };

  const allowed = ["image/jpeg", "image/png", "image/webp"];
  if (!allowed.includes(file.type)) return { success: false, error: "Format non supporté (JPG, PNG, WebP)" };
  if (file.size > 10 * 1024 * 1024) return { success: false, error: "Fichier trop volumineux (max 10 Mo)" };

  const ext = file.name.split(".").pop() || "jpg";
  const filePath = `${ticketId}/${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await db()
    .storage.from("ticket-attachments")
    .upload(filePath, file.bytes, { contentType: file.type, upsert: false, cacheControl: "31536000, immutable" });
  if (uploadError) throw uploadError;

  const { data: urlData, error: signError } = await db()
    .storage.from("ticket-attachments")
    .createSignedUrl(filePath, 60 * 60 * 24 * 365);
  if (signError || !urlData?.signedUrl) throw signError || new Error("Failed to create signed URL");

  const { error: msgError } = await db().from("ticket_messages").insert({
    ticket_id: ticketId,
    sender_id: user.id,
    sender_type: isAdmin ? "admin" : "user",
    encrypted_content: await encryptAES(`[IMAGE]${urlData.signedUrl}`),
  });
  if (msgError) throw msgError;

  return { success: true, image_url: urlData.signedUrl };
}

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

async function requireTicketAdmin(token: unknown) {
  const { user, isAdmin } = await requireTicketUser(token);
  if (!isAdmin) throw new TicketError("Accès refusé");
  return user;
}

export async function listTickets(token: unknown, archived = false) {
  await requireTicketAdmin(token);
  let q = db()
    .from("support_tickets")
    .select("id, order_id, user_id, status, created_at, updated_at, archived_at")
    .order("updated_at", { ascending: false })
    .limit(200);
  q = archived ? q.not("archived_at", "is", null) : q.is("archived_at", null);
  const { data: tickets, error } = await q;
  if (error) throw error;

  const userIds = [...new Set((tickets || []).map((t: any) => t.user_id))];
  const usersMap: Record<string, { username: string; is_verified: boolean }> = {};
  if (userIds.length > 0) {
    const { data: users } = await db().from("app_users").select("id, username, is_verified").in("id", userIds);
    for (const u of users || []) usersMap[u.id] = { username: u.username, is_verified: u.is_verified };
  }

  const ticketIds = (tickets || []).map((t: any) => t.id);
  const msgCountMap: Record<string, number> = {};
  if (ticketIds.length > 0) {
    const { data: counts } = await db().from("ticket_messages").select("ticket_id").in("ticket_id", ticketIds);
    for (const c of counts || []) msgCountMap[c.ticket_id] = (msgCountMap[c.ticket_id] || 0) + 1;
  }

  return {
    success: true,
    tickets: (tickets || []).map((t: any) => ({
      ...t,
      username: usersMap[t.user_id]?.username || "Inconnu",
      is_verified: usersMap[t.user_id]?.is_verified || false,
      message_count: msgCountMap[t.id] || 0,
    })),
  };
}

export async function updateTicketStatus(token: unknown, ticketId: string, status: string) {
  await requireTicketAdmin(token);
  if (!ticketId || !status) return { success: false, error: "Paramètres manquants" };
  if (!["open", "replied", "closed"].includes(status)) return { success: false, error: "Statut invalide" };
  const { error } = await db()
    .from("support_tickets")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", ticketId);
  if (error) throw error;
  return { success: true };
}

export async function setTicketArchived(token: unknown, ticketId: string, archived: boolean) {
  await requireTicketAdmin(token);
  if (!ticketId) return { success: false, error: "ticket_id requis" };
  const { error } = await db()
    .from("support_tickets")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", ticketId);
  if (error) throw error;
  return { success: true };
}

export async function toggleVerified(token: unknown, userId: string, verified: boolean) {
  await requireTicketAdmin(token);
  if (!userId || typeof verified !== "boolean") return { success: false, error: "Paramètres manquants" };
  const { error } = await db().from("app_users").update({ is_verified: verified }).eq("id", userId);
  if (error) throw error;
  return { success: true };
}

export async function editTicketMessage(token: unknown, messageId: string, content: string) {
  await requireTicketAdmin(token);
  if (!messageId || !content?.trim()) return { success: false, error: "Paramètres manquants" };
  const { data: msg } = await db().from("ticket_messages").select("id, encrypted_content").eq("id", messageId).maybeSingle();
  if (!msg) return { success: false, error: "Message introuvable" };
  const current = await decryptAES(msg.encrypted_content);
  if (current.startsWith("[IMAGE]")) return { success: false, error: "Les images ne peuvent pas être modifiées" };
  const { error } = await db()
    .from("ticket_messages")
    .update({ encrypted_content: await encryptAES(content.trim()), edited_at: new Date().toISOString() })
    .eq("id", messageId);
  if (error) throw error;
  return { success: true };
}

export async function deleteTicketMessage(token: unknown, messageId: string) {
  await requireTicketAdmin(token);
  if (!messageId) return { success: false, error: "Paramètres manquants" };
  const { data: msg } = await db().from("ticket_messages").select("id, encrypted_content").eq("id", messageId).maybeSingle();
  if (msg) {
    try {
      const current = await decryptAES(msg.encrypted_content);
      if (current.startsWith("[IMAGE]")) {
        const match = current.slice(7).match(/ticket-attachments\/([^?]+)/);
        if (match) await db().storage.from("ticket-attachments").remove([match[1]]);
      }
    } catch {
      /* ignore */
    }
  }
  const { error } = await db().from("ticket_messages").delete().eq("id", messageId);
  if (error) throw error;
  return { success: true };
}

export async function searchTicketUsers(token: unknown, query: string) {
  await requireTicketAdmin(token);
  const q = String(query || "").trim().slice(0, 40);
  if (q.length < 2) return { success: true, users: [] };
  const safe = q.replace(/[%_,()]/g, "");
  if (!safe) return { success: true, users: [] };
  const { data: users, error } = await db()
    .from("app_users")
    .select("id, username, grade")
    .ilike("username", `%${safe}%`)
    .order("username", { ascending: true })
    .limit(20);
  if (error) throw error;
  return { success: true, users: users || [] };
}

export async function listParticipants(token: unknown, ticketId: string) {
  await requireTicketAdmin(token);
  if (!ticketId) return { success: false, error: "ID ticket manquant" };
  const { data: ticket } = await db().from("support_tickets").select("id, user_id").eq("id", ticketId).maybeSingle();
  if (!ticket) return { success: false, error: "Ticket introuvable" };

  const { data: rows } = await db()
    .from("ticket_participants")
    .select("id, user_id, role, created_at")
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: true });

  const ids = [...new Set([ticket.user_id, ...(rows || []).map((r: any) => r.user_id)])];
  const { data: profiles } = await db().from("app_users").select("id, username, grade, avatar_url").in("id", ids);
  const map: Record<string, any> = {};
  for (const p of profiles || []) map[p.id] = p;

  return {
    success: true,
    participants: [
      {
        id: null,
        user_id: ticket.user_id,
        username: map[ticket.user_id]?.username || "Inconnu",
        avatar_url: map[ticket.user_id]?.avatar_url || null,
        role: "buyer",
        removable: false,
      },
      ...(rows || []).map((r: any) => ({
        id: r.id,
        user_id: r.user_id,
        username: map[r.user_id]?.username || "Inconnu",
        avatar_url: map[r.user_id]?.avatar_url || null,
        role: map[r.user_id]?.grade === "Admin" ? "admin" : r.role || "support",
        removable: true,
      })),
    ],
  };
}

export async function addParticipant(token: unknown, ticketId: string, userId: string) {
  const admin = await requireTicketAdmin(token);
  if (!ticketId || !userId) return { success: false, error: "Paramètres manquants" };

  const { data: ticket } = await db()
    .from("support_tickets")
    .select("id, user_id, order_id")
    .eq("id", ticketId)
    .maybeSingle();
  if (!ticket) return { success: false, error: "Ticket introuvable" };
  if (ticket.user_id === userId) return { success: false, error: "Cet utilisateur est déjà l'acheteur" };

  const { data: target } = await db().from("app_users").select("id, username, grade").eq("id", userId).maybeSingle();
  if (!target) return { success: false, error: "Utilisateur introuvable" };

  const { error } = await db().from("ticket_participants").upsert(
    { ticket_id: ticketId, user_id: userId, role: target.grade === "Admin" ? "admin" : "support", added_by: admin.id },
    { onConflict: "ticket_id,user_id" },
  );
  if (error) throw error;

  void notifyUser(
    userId,
    "ticket_admin_reply",
    { ticket_id: String(ticketId).slice(0, 8), order_id: ticket.order_id || "" },
    { text: "🎫 Voir le ticket", url: `${siteBaseUrl()}/?tab=contact&orders=1&ticket=${ticket.order_id}` },
  );

  return { success: true };
}

export async function removeParticipant(token: unknown, ticketId: string, userId: string) {
  await requireTicketAdmin(token);
  if (!ticketId || !userId) return { success: false, error: "Paramètres manquants" };
  const { error } = await db()
    .from("ticket_participants")
    .delete()
    .eq("ticket_id", ticketId)
    .eq("user_id", userId);
  if (error) throw error;
  return { success: true };
}
