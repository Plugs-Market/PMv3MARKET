import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { SITE_BASE_URL } from "../_shared/site-url.ts";

import { notifyUser } from "../_shared/notify-user.ts";
import { notifyTicketStaff } from "../_shared/notify-ticket-staff.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  return bytes;
}
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

let _cachedKey: CryptoKey | null = null;
async function getAESKey(): Promise<CryptoKey> {
  if (_cachedKey) return _cachedKey;
  const keyHex = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!keyHex) throw new Error("AES_ENCRYPTION_KEY not set");
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    keyBytes = hexToBytes(keyHex);
  } else {
    const encoded = new TextEncoder().encode(keyHex);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    keyBytes = new Uint8Array(hashBuffer);
  }
  _cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return _cachedKey;
}

async function encryptAES(plaintext: string): Promise<string> {
  const key = await getAESKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return bytesToBase64(iv) + ":" + bytesToBase64(new Uint8Array(ciphertext));
}

async function decryptAES(encrypted: string): Promise<string> {
  const key = await getAESKey();
  const [ivB64, ctB64] = encrypted.split(":");
  if (!ivB64 || !ctB64) return encrypted;
  try {
    const iv = base64ToBytes(ivB64);
    const ciphertext = base64ToBytes(ctB64);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return new TextDecoder().decode(decrypted);
  } catch {
    return encrypted;
  }
}

async function hashTokenSHA256(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function validateUser(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  return user;
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Un participant ajouté après coup a les mêmes droits de lecture/écriture
// que l'acheteur sur le ticket (et la commande liée).
async function isParticipant(
  supabase: ReturnType<typeof createClient>,
  ticketId: string,
  userId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("ticket_participants")
    .select("id")
    .eq("ticket_id", ticketId)
    .eq("user_id", userId)
    .maybeSingle();
  return !!data;
}

async function canAccessOrder(
  supabase: ReturnType<typeof createClient>,
  orderId: string,
  userId: string,
): Promise<boolean> {
  const { data: ticket } = await supabase
    .from("support_tickets")
    .select("id")
    .eq("order_id", orderId)
    .maybeSingle();
  if (!ticket) return false;
  return await isParticipant(supabase, ticket.id, userId);
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Check if it's a FormData upload
    const contentType = req.headers.get("content-type") || "";
    let body: any;
    let uploadFile: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      body = {
        action: formData.get("action") as string,
        token: formData.get("token") as string,
        session_token: formData.get("session_token") as string,
        ticket_id: formData.get("ticket_id") as string,
      };
      uploadFile = formData.get("file") as File | null;
    } else {
      body = await req.json();
    }
    const { action, token, session_token } = body;
    const authToken = token || session_token;

    const user = await validateUser(supabase, authToken);
    if (!user) return json({ success: false, error: "Non authentifié" }, 401);

    const isAdmin = user.grade === "Admin";

    // === USER: Create ticket for an order ===
    if (action === "create_ticket") {
      const { order_id } = body;
      if (!order_id) return json({ success: false, error: "ID commande manquant" });

      // Verify order belongs to user
      const { data: order } = await supabase
        .from("orders")
        .select("id, user_id, status")
        .eq("id", order_id)
        .maybeSingle();

      if (!order || order.user_id !== user.id) return json({ success: false, error: "Commande introuvable" });

      // Block ticket creation for unpaid orders (still in payment flow).
      if (order.status === "en_attente") {
        return json({ success: false, error: "Cette commande n'est pas encore payée. Finalisez le paiement avant d'ouvrir un ticket." });
      }

      // Check if ticket already exists
      const { data: existing } = await supabase
        .from("support_tickets")
        .select("id")
        .eq("order_id", order_id)
        .maybeSingle();

      if (existing) return json({ success: true, ticket_id: existing.id });

      const { data: ticket, error } = await supabase
        .from("support_tickets")
        .insert({ order_id, user_id: user.id })
        .select("id")
        .single();

      if (error) throw error;
      return json({ success: true, ticket_id: ticket.id });
    }

    // === USER: Get ticket for an order ===
    if (action === "get_ticket") {
      const { order_id } = body;
      if (!order_id) return json({ success: false, error: "ID commande manquant" });

      const { data: ticketRow } = await supabase
        .from("support_tickets")
        .select("id, status, created_at, user_id")
        .eq("order_id", order_id)
        .maybeSingle();
      let ticket: { id: string; status: string; created_at: string } | null = null;
      if (ticketRow) {
        const allowed =
          isAdmin ||
          ticketRow.user_id === user.id ||
          (await isParticipant(supabase, ticketRow.id, user.id));
        if (allowed) {
          ticket = { id: ticketRow.id, status: ticketRow.status, created_at: ticketRow.created_at };
        } else {
          // Aucun contenu ni métadonnée ne doit fuiter vers un compte non autorisé.
          return json({ success: false, access_denied: true, error: "Accès refusé" });
        }
      } else if (!isAdmin) {
        const { data: ownOrder } = await supabase
          .from("orders").select("id").eq("id", order_id).eq("user_id", user.id).maybeSingle();
        if (!ownOrder) return json({ success: false, access_denied: true, error: "Accès refusé" });
      }


      // Check if order has MEET-UP products — based on the type the user ACTUALLY chose
      // at order time (selected_product_type), not on all the types a product may support.
      // A multi-type product ordered as "ENVOIE POSTAL" must NOT trigger MEET-UP verification.
      let hasMeetup = false;
      const { data: orderItems } = await supabase
        .from("order_items")
        .select("product_id, selected_product_type")
        .eq("order_id", order_id);
      if (orderItems && orderItems.length > 0) {
        // First: any item whose recorded selection is MEET-UP / LIVRAISON triggers verification.
        hasMeetup = orderItems.some((oi: any) => {
          const t = (oi.selected_product_type || "").trim();
          return t === "MEET-UP" || t === "LIVRAISON";
        });
        // Legacy fallback: for items WITHOUT a recorded selection (older orders),
        // fall back to inspecting the product_type catalog field.
        if (!hasMeetup) {
          const missingIds = [...new Set(
            orderItems
              .filter((oi: any) => !oi.selected_product_type)
              .map((oi: any) => oi.product_id)
          )];
          if (missingIds.length > 0) {
            const { data: products } = await supabase
              .from("products")
              .select("id, product_type")
              .in("id", missingIds);
            hasMeetup = (products || []).some((p: any) => {
              const pt = p.product_type || "";
              return pt === "MEET-UP" || pt === "LIVRAISON"
                || pt.split(",").map((s: string) => s.trim()).some((t: string) => t === "MEET-UP" || t === "LIVRAISON");
            });
          }
        }
      }

      // Get user's verified status
      const { data: currentUser } = await supabase
        .from("app_users")
        .select("is_verified")
        .eq("id", user.id)
        .maybeSingle();

      return json({ success: true, ticket: ticket || null, has_meetup: hasMeetup, is_verified: currentUser?.is_verified || false });
    }

    // === USER/ADMIN: Get order details (items + shipping) for a ticket ===
    if (action === "get_order_details") {
      const { order_id } = body;
      if (!order_id) return json({ success: false, error: "ID commande manquant" });

      // Verify access
      const { data: order } = await supabase
        .from("orders")
        .select("id, user_id, total, status, created_at, payment_method")
        .eq("id", order_id)
        .maybeSingle();
      if (!order) return json({ success: false, error: "Commande introuvable" });
      if (!isAdmin && order.user_id !== user.id && !(await canAccessOrder(supabase, order_id, user.id))) {
        return json({ success: false, error: "Accès refusé" });
      }

      // Get order items (incl. bitrefill + kinguin status to detect failed auto-deliveries)
      const { data: items } = await supabase
        .from("order_items")
        .select("id, product_id, product_name, variant_label, quantity, price, bitrefill_status, bitrefill_invoice_id, kinguin_status, kinguin_order_id, kinguin_delivery")
        .eq("order_id", order_id)
        .order("created_at", { ascending: true });

      // Determine order type from payment method + items
      let orderType = "Commande";
      const shippingItem = (items || []).find((it: any) => typeof it.product_name === "string" && it.product_name.startsWith("Livraison:"));
      if (order.payment_method === "meetup") {
        orderType = "Meetup";
      } else if (shippingItem) {
        const title = String(shippingItem.product_name).replace(/^Livraison:\s*/, "").trim();
        orderType = `Envoi postal — ${title}`;
      } else {
        orderType = "Services";
      }

      // Detect Bitrefill / Kinguin items and whether the admin can retry/repost the delivery.
      let hasBitrefillFailed = false;
      let hasBitrefillItems = false;
      let hasBitrefillDelivery = false;
      let hasKinguinItems = false;
      let hasKinguinDelivery = false;
      let hasKinguinFailed = false;
      const productIds = Array.from(new Set((items || []).map((it: any) => it.product_id).filter(Boolean)));
      if (productIds.length > 0) {
        const { data: prods } = await supabase
          .from("products").select("id, bitrefill_product_id, kinguin_product_id").in("id", productIds);
        const bitrefillSet = new Set((prods || []).filter((p: any) => p.bitrefill_product_id).map((p: any) => p.id));
        const kinguinSet = new Set((prods || []).filter((p: any) => p.kinguin_product_id).map((p: any) => p.id));
        // Also include products whose variants are linked to a Kinguin offer
        const { data: kVars } = await supabase
          .from("product_variants")
          .select("product_id")
          .in("product_id", productIds)
          .not("kinguin_product_id", "is", null);
        for (const v of kVars || []) kinguinSet.add((v as any).product_id);
        hasBitrefillItems = (items || []).some((it: any) => bitrefillSet.has(it.product_id));
        hasBitrefillDelivery = (items || []).some((it: any) =>
          bitrefillSet.has(it.product_id) &&
          !!it.bitrefill_invoice_id &&
          (it.bitrefill_status === "complete" || it.bitrefill_status === "delivered")
        );
        hasBitrefillFailed = (items || []).some((it: any) =>
          bitrefillSet.has(it.product_id) &&
          (it.bitrefill_status === "failed" || (!it.bitrefill_invoice_id && it.bitrefill_status !== "complete" && it.bitrefill_status !== "delivered"))
        );
        hasKinguinItems = (items || []).some((it: any) => kinguinSet.has(it.product_id));
        hasKinguinDelivery = (items || []).some((it: any) =>
          kinguinSet.has(it.product_id) &&
          !!it.kinguin_delivery &&
          (it.kinguin_status === "delivered" || it.kinguin_status === "complete")
        );
        hasKinguinFailed = (items || []).some((it: any) =>
          kinguinSet.has(it.product_id) &&
          (it.kinguin_status === "failed" || (!it.kinguin_order_id && it.kinguin_status !== "delivered" && it.kinguin_status !== "complete"))
        );
      }

      // Get shipping fields (decrypted)
      const { data: shippingFields } = await supabase
        .from("order_shipping_fields")
        .select("field_label, encrypted_value")
        .eq("order_id", order_id);

      // Find the shipping method (by title from "Livraison: <title>" item) to attach field types
      let methodFieldByLabel: Record<string, any> = {};
      if (shippingItem) {
        const shippingTitle = String(shippingItem.product_name).replace(/^Livraison:\s*/, "").trim();
        const { data: sm } = await supabase
          .from("shipping_methods")
          .select("form_fields")
          .eq("title", shippingTitle)
          .maybeSingle();
        const formFields = Array.isArray((sm as any)?.form_fields) ? (sm as any).form_fields : [];
        for (const f of formFields) {
          if (f && typeof f.label === "string") methodFieldByLabel[f.label] = f;
        }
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
        })
      );

      return json({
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
      });
    }


    // === USER/ADMIN: Update shipping fields for an order ===
    if (action === "update_shipping_fields") {
      const { order_id, fields } = body;
      if (!order_id || !Array.isArray(fields)) {
        return json({ success: false, error: "Paramètres manquants" });
      }

      const { data: order } = await supabase
        .from("orders")
        .select("id, user_id, status")
        .eq("id", order_id)
        .maybeSingle();
      if (!order) return json({ success: false, error: "Commande introuvable" });
      if (!isAdmin && order.user_id !== user.id) return json({ success: false, error: "Accès refusé" });
      if (!isAdmin && (order.status === "livree" || order.status === "annulee")) {
        return json({ success: false, error: "Cette commande ne peut plus être modifiée" });
      }

      // Fetch existing rows to know which labels exist
      const { data: existing } = await supabase
        .from("order_shipping_fields")
        .select("id, field_label")
        .eq("order_id", order_id);

      const byLabel: Record<string, string> = {};
      for (const f of fields) {
        if (!f || typeof f.label !== "string" || typeof f.value !== "string") continue;
        const v = f.value.trim().slice(0, 500);
        if (!v) continue;
        byLabel[f.label] = v;
      }

      // Update existing rows; ignore unknown labels (don't allow arbitrary new fields)
      for (const row of existing || []) {
        const newVal = byLabel[(row as any).field_label];
        if (newVal === undefined) continue;
        const enc = await encryptAES(newVal);
        await supabase
          .from("order_shipping_fields")
          .update({ encrypted_value: enc })
          .eq("id", (row as any).id);
      }

      // Return updated decrypted list
      const { data: refreshed } = await supabase
        .from("order_shipping_fields")
        .select("field_label, encrypted_value")
        .eq("order_id", order_id);
      const decrypted = await Promise.all(
        (refreshed || []).map(async (f: any) => ({
          label: f.field_label,
          value: await decryptAES(f.encrypted_value),
        }))
      );
      return json({ success: true, shipping: decrypted });
    }

    // === USER/ADMIN: Get messages for a ticket ===
    if (action === "get_messages") {
      const { ticket_id } = body;
      if (!ticket_id) return json({ success: false, error: "ID ticket manquant" });

      // Verify access
      const { data: ticket } = await supabase
        .from("support_tickets")
        .select("id, user_id")
        .eq("id", ticket_id)
        .maybeSingle();

      if (!ticket) return json({ success: false, error: "Ticket introuvable" });
      if (!isAdmin && ticket.user_id !== user.id && !(await isParticipant(supabase, ticket.id, user.id))) {
        return json({ success: false, error: "Accès refusé" });
      }

      const { data: messages, error } = await supabase
        .from("ticket_messages")
        .select("id, sender_id, sender_type, encrypted_content, created_at, edited_at")
        .eq("ticket_id", ticket_id)
        .order("created_at", { ascending: true });

      if (error) throw error;

      // Resolve display identity per sender:
      //  - admin  → "Admin"
      //  - buyer  → pseudo de l'acheteur
      //  - support→ participant ajouté par un admin : le pseudo n'est JAMAIS
      //             exposé aux non-admins, on affiche "Utilisateur support".
      const senderIds = Array.from(new Set((messages || []).map((m: any) => m.sender_id).filter(Boolean)));
      const nameById = new Map<string, string>();
      if (senderIds.length > 0) {
        const { data: users } = await supabase
          .from("app_users")
          .select("id, username")
          .in("id", senderIds);
        for (const u of users || []) nameById.set(u.id, u.username);
      }

      // Decrypt messages and re-sign image URLs
      const decrypted = await Promise.all(
        (messages || []).map(async (m: any) => {
          let content = await decryptAES(m.encrypted_content);
          // Re-sign image URLs for private bucket
          if (content.startsWith("[IMAGE]")) {
            const oldUrl = content.slice(7);
            // Extract file path from URL (ticket_id/filename.ext)
            const match = oldUrl.match(/ticket-attachments\/([^?]+)/);
            if (match) {
              const filePath = match[1];
              const { data: signedData } = await supabase.storage
                .from("ticket-attachments")
                .createSignedUrl(filePath, 60 * 60 * 24); // 24h
              if (signedData?.signedUrl) {
                content = `[IMAGE]${signedData.signedUrl}`;
              }
            }
          }
          const role = m.sender_type === "admin"
            ? "admin"
            : m.sender_id === ticket.user_id
              ? "buyer"
              : "support";
          let label: string;
          if (role === "admin") label = "Admin";
          else if (role === "buyer") label = nameById.get(m.sender_id) || "Acheteur";
          else label = isAdmin ? `${nameById.get(m.sender_id) || "Support"} (Support)` : "Utilisateur support";
          return {
            id: m.id,
            sender_id: m.sender_id,
            sender_type: m.sender_type,
            sender_role: role,
            sender_label: label,
            is_me: m.sender_id === user.id,
            content,
            created_at: m.created_at,
            edited_at: m.edited_at,
          };
        })
      );

      return json({ success: true, messages: decrypted });
    }


    // === USER/ADMIN: Send message ===
    if (action === "send_message") {
      const { ticket_id, content } = body;
      if (!ticket_id || !content?.trim()) return json({ success: false, error: "Message vide" });

      const { data: ticket } = await supabase
        .from("support_tickets")
        .select("id, user_id, status, order_id")
        .eq("id", ticket_id)
        .maybeSingle();

      if (!ticket) return json({ success: false, error: "Ticket introuvable" });
      if (!isAdmin && ticket.user_id !== user.id && !(await isParticipant(supabase, ticket.id, user.id))) {
        return json({ success: false, error: "Accès refusé" });
      }
      if (ticket.status === "closed") return json({ success: false, error: "Ticket fermé" });

      const encrypted = await encryptAES(content.trim());

      const { error } = await supabase.from("ticket_messages").insert({
        ticket_id,
        sender_id: user.id,
        sender_type: isAdmin ? "admin" : "user",
        encrypted_content: encrypted,
      });

      if (error) throw error;

      const isBuyer = ticket.user_id === user.id;

      // Réponse d'un admin OU d'un support ajouté au ticket → notif à l'acheteur
      if (!isBuyer) {
        if (ticket.status === "open") {
          await supabase.from("support_tickets").update({ status: "replied", updated_at: new Date().toISOString() }).eq("id", ticket_id);
        }
        notifyUser(supabase, ticket.user_id, "ticket_admin_reply", {
          ticket_id: ticket_id.slice(0, 8),
          order_id: ticket.order_id || "",
        }, {
          text: "🎫 Voir le ticket",
          url: `${SITE_BASE_URL}/?tab=contact&orders=1&ticket=${ticket.order_id}`,
        });
      }

      // Réponse de l'acheteur → notif à tous les admins + supports du ticket
      if (isBuyer) {
        if (ticket.status === "replied") {
          await supabase.from("support_tickets").update({ status: "open", updated_at: new Date().toISOString() }).eq("id", ticket_id);
        }
        const preview = content.trim().slice(0, 200);
        const orderId = ticket.order_id || "";
        notifyTicketStaff(
          supabase,
          "ticket_user_reply",
          ticket_id,
          {
            username: user.username,
            ticket_id: ticket_id,
            order_id: orderId,
            message_preview: preview,
          },
          {
            text: "🎫 Ouvrir le ticket",
            url: `${SITE_BASE_URL}/?admin=tickets&ticket=${orderId}`,
          },
          [user.id],
          {
            text: "🎫 Ouvrir le ticket",
            url: `${SITE_BASE_URL}/?tab=contact&orders=1&ticket=${orderId}`,
          },
        );
      }


      return json({ success: true });
    }

    // === ADMIN: List all tickets ===
    if (action === "list_tickets") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);

      const archivedOnly = !!body.archived;
      let q = supabase
        .from("support_tickets")
        .select("id, order_id, user_id, status, created_at, updated_at, archived_at")
        .order("updated_at", { ascending: false })
        .limit(200);
      if (archivedOnly) q = q.not("archived_at", "is", null);
      else q = q.is("archived_at", null);
      const { data: tickets, error } = await q;

      if (error) throw error;

      // Enrich with usernames and verified status
      const userIds = [...new Set((tickets || []).map((t: any) => t.user_id))];
      let usersMap: Record<string, { username: string; is_verified: boolean }> = {};
      if (userIds.length > 0) {
        const { data: users } = await supabase.from("app_users").select("id, username, is_verified").in("id", userIds);
        for (const u of users || []) usersMap[u.id] = { username: u.username, is_verified: u.is_verified };
      }

      // Get message counts
      const ticketIds = (tickets || []).map((t: any) => t.id);
      let msgCountMap: Record<string, number> = {};
      if (ticketIds.length > 0) {
        const { data: counts } = await supabase
          .from("ticket_messages")
          .select("ticket_id")
          .in("ticket_id", ticketIds);
        for (const c of counts || []) {
          msgCountMap[c.ticket_id] = (msgCountMap[c.ticket_id] || 0) + 1;
        }
      }

      const enriched = (tickets || []).map((t: any) => ({
        ...t,
        username: usersMap[t.user_id]?.username || "Inconnu",
        is_verified: usersMap[t.user_id]?.is_verified || false,
        message_count: msgCountMap[t.id] || 0,
      }));

      return json({ success: true, tickets: enriched });
    }

    // === ADMIN: Close/reopen ticket ===
    if (action === "update_ticket_status") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);

      const { ticket_id, status } = body;
      if (!ticket_id || !status) return json({ success: false, error: "Paramètres manquants" });

      const validStatuses = ["open", "replied", "closed"];
      if (!validStatuses.includes(status)) return json({ success: false, error: "Statut invalide" });

      const { error } = await supabase
        .from("support_tickets")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", ticket_id);

      if (error) throw error;
      return json({ success: true });
    }

    // === ADMIN: Archive / unarchive ticket ===
    if (action === "archive_ticket" || action === "unarchive_ticket") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);
      const { ticket_id } = body;
      if (!ticket_id) return json({ success: false, error: "ticket_id requis" });
      const archived_at = action === "archive_ticket" ? new Date().toISOString() : null;
      const { error } = await supabase
        .from("support_tickets")
        .update({ archived_at })
        .eq("id", ticket_id);
      if (error) throw error;
      return json({ success: true });
    }


    // === USER: Upload image to ticket ===
    if (action === "upload_image") {
      const { ticket_id } = body;
      if (!ticket_id || !uploadFile) return json({ success: false, error: "Fichier ou ticket manquant" });

      const { data: ticket } = await supabase
        .from("support_tickets")
        .select("id, user_id, status")
        .eq("id", ticket_id)
        .maybeSingle();

      if (!ticket) return json({ success: false, error: "Ticket introuvable" });
      if (!isAdmin && ticket.user_id !== user.id && !(await isParticipant(supabase, ticket.id, user.id))) {
        return json({ success: false, error: "Accès refusé" });
      }
      if (ticket.status === "closed") return json({ success: false, error: "Ticket fermé" });

      const allowed = ["image/jpeg", "image/png", "image/webp"];
      if (!allowed.includes(uploadFile.type)) return json({ success: false, error: "Format non supporté (JPG, PNG, WebP)" });
      if (uploadFile.size > 10 * 1024 * 1024) return json({ success: false, error: "Fichier trop volumineux (max 10 Mo)" });

      const ext = uploadFile.name.split(".").pop() || "jpg";
      const filePath = `${ticket_id}/${crypto.randomUUID()}.${ext}`;

      const arrayBuffer = await uploadFile.arrayBuffer();
      const { error: uploadError } = await supabase.storage
        .from("ticket-attachments")
        .upload(filePath, arrayBuffer, { contentType: uploadFile.type, upsert: false });

      if (uploadError) throw uploadError;

      const { data: urlData, error: signError } = await supabase.storage.from("ticket-attachments").createSignedUrl(filePath, 60 * 60 * 24 * 7); // 7 days
      if (signError || !urlData?.signedUrl) throw signError || new Error("Failed to create signed URL");
      const imageUrl = urlData.signedUrl;

      // Save as a message with image marker
      const encrypted = await encryptAES(`[IMAGE]${imageUrl}`);
      const { error: msgError } = await supabase.from("ticket_messages").insert({
        ticket_id,
        sender_id: user.id,
        sender_type: isAdmin ? "admin" : "user",
        encrypted_content: encrypted,
      });
      if (msgError) throw msgError;

      return json({ success: true, image_url: imageUrl });
    }

    // === ADMIN: Toggle user verified status ===
    if (action === "toggle_verified") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);

      const { user_id, verified } = body;
      if (!user_id || typeof verified !== "boolean") return json({ success: false, error: "Paramètres manquants" });

      const { error } = await supabase
        .from("app_users")
        .update({ is_verified: verified })
        .eq("id", user_id);

      if (error) throw error;
      return json({ success: true });
    }


    // === ADMIN: Edit ticket message (text only) ===
    if (action === "edit_ticket_message") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);
      const { message_id, content } = body;
      if (!message_id || !content?.trim()) return json({ success: false, error: "Paramètres manquants" });

      const { data: msg } = await supabase
        .from("ticket_messages")
        .select("id, encrypted_content")
        .eq("id", message_id)
        .maybeSingle();
      if (!msg) return json({ success: false, error: "Message introuvable" });

      const current = await decryptAES(msg.encrypted_content);
      if (current.startsWith("[IMAGE]")) {
        return json({ success: false, error: "Les images ne peuvent pas être modifiées" });
      }

      const encrypted = await encryptAES(content.trim());
      const { error } = await supabase
        .from("ticket_messages")
        .update({ encrypted_content: encrypted, edited_at: new Date().toISOString() })
        .eq("id", message_id);
      if (error) throw error;
      return json({ success: true });
    }

    // === ADMIN: Delete ticket message ===
    if (action === "delete_ticket_message") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);
      const { message_id } = body;
      if (!message_id) return json({ success: false, error: "Paramètres manquants" });

      // If it's an image, also remove the storage object
      const { data: msg } = await supabase
        .from("ticket_messages")
        .select("id, encrypted_content")
        .eq("id", message_id)
        .maybeSingle();
      if (msg) {
        try {
          const current = await decryptAES(msg.encrypted_content);
          if (current.startsWith("[IMAGE]")) {
            const match = current.slice(7).match(/ticket-attachments\/([^?]+)/);
            if (match) {
              await supabase.storage.from("ticket-attachments").remove([match[1]]);
            }
          }
        } catch { /* ignore */ }
      }

      const { error } = await supabase.from("ticket_messages").delete().eq("id", message_id);
      if (error) throw error;
      return json({ success: true });
    }

    // === ADMIN: Search site users to add as ticket participants ===
    if (action === "search_ticket_users") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);
      const q = String(body.query || "").trim().slice(0, 40);
      if (q.length < 2) return json({ success: true, users: [] });
      const safe = q.replace(/[%_,()]/g, "");
      if (!safe) return json({ success: true, users: [] });
      const { data: users, error } = await supabase
        .from("app_users")
        .select("id, username, grade")
        .ilike("username", `%${safe}%`)
        .order("username", { ascending: true })
        .limit(20);
      if (error) throw error;
      return json({ success: true, users: users || [] });
    }

    // === ADMIN/USER: List everyone who has access to the ticket ===
    if (action === "list_participants") {
      // SECURITY: la gestion des participants (lecture incluse) est réservée
      // aux administrateurs — elle expose la liste des comptes ayant accès.
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);
      const { ticket_id } = body;
      if (!ticket_id) return json({ success: false, error: "ID ticket manquant" });

      const { data: ticket } = await supabase
        .from("support_tickets")
        .select("id, user_id")
        .eq("id", ticket_id)
        .maybeSingle();
      if (!ticket) return json({ success: false, error: "Ticket introuvable" });


      const { data: rows } = await supabase
        .from("ticket_participants")
        .select("id, user_id, role, created_at")
        .eq("ticket_id", ticket_id)
        .order("created_at", { ascending: true });

      const ids = [...new Set([ticket.user_id, ...(rows || []).map((r: any) => r.user_id)])];
      const { data: profiles } = await supabase
        .from("app_users")
        .select("id, username, grade, avatar_url")
        .in("id", ids);
      const map: Record<string, any> = {};
      for (const p of profiles || []) map[p.id] = p;

      const participants = [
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
      ];

      return json({ success: true, participants });
    }

    // === ADMIN: Add a participant to a ticket ===
    if (action === "add_participant") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);
      const { ticket_id, user_id } = body;
      if (!ticket_id || !user_id) return json({ success: false, error: "Paramètres manquants" });

      const { data: ticket } = await supabase
        .from("support_tickets")
        .select("id, user_id, order_id")
        .eq("id", ticket_id)
        .maybeSingle();
      if (!ticket) return json({ success: false, error: "Ticket introuvable" });
      if (ticket.user_id === user_id) return json({ success: false, error: "Cet utilisateur est déjà l'acheteur" });

      const { data: target } = await supabase
        .from("app_users")
        .select("id, username, grade")
        .eq("id", user_id)
        .maybeSingle();
      if (!target) return json({ success: false, error: "Utilisateur introuvable" });

      const { error } = await supabase.from("ticket_participants").upsert(
        {
          ticket_id,
          user_id,
          role: target.grade === "Admin" ? "admin" : "support",
          added_by: user.id,
        },
        { onConflict: "ticket_id,user_id" },
      );
      if (error) throw error;

      notifyUser(supabase, user_id, "ticket_admin_reply", { ticket_id: String(ticket_id).slice(0, 8), order_id: ticket.order_id || "" }, {
        text: "🎫 Voir le ticket",
        url: `${SITE_BASE_URL}/?tab=contact&orders=1&ticket=${ticket.order_id}`,
      });

      return json({ success: true });
    }

    // === ADMIN: Remove a participant ===
    if (action === "remove_participant") {
      if (!isAdmin) return json({ success: false, error: "Accès refusé" }, 403);
      const { ticket_id, user_id } = body;
      if (!ticket_id || !user_id) return json({ success: false, error: "Paramètres manquants" });
      const { error } = await supabase
        .from("ticket_participants")
        .delete()
        .eq("ticket_id", ticket_id)
        .eq("user_id", user_id);
      if (error) throw error;
      return json({ success: true });
    }

    return json({ success: false, error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ success: false, error: (e as Error).message }, 500);
  }
});
