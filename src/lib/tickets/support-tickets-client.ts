/**
 * Adaptateur client : conserve la signature historique
 * `invoke("support-tickets", { body })` en routant vers les server functions
 * TanStack Start.
 */
import {
  ticketAddParticipant,
  ticketCreate,
  ticketDeleteMessage,
  ticketEditMessage,
  ticketGet,
  ticketList,
  ticketListParticipants,
  ticketMessages,
  ticketOrderDetails,
  ticketRemoveParticipant,
  ticketSearchUsers,
  ticketSendMessage,
  ticketSetArchived,
  ticketSetStatus,
  ticketToggleVerified,
  ticketUpdateShippingFields,
} from "./support-tickets.functions";

type Body = Record<string, any>;

export async function invokeSupportTickets(opts: { body: Body }): Promise<{ data: any; error: null }> {
  const b = opts.body || {};
  const token = b.token || b.session_token || "";
  const run = async (): Promise<any> => {
    switch (b.action) {
      case "create_ticket":
        return ticketCreate({ data: { token, order_id: b.order_id } });
      case "get_ticket":
        return ticketGet({ data: { token, order_id: b.order_id } });
      case "get_order_details":
        return ticketOrderDetails({ data: { token, order_id: b.order_id } });
      case "update_shipping_fields":
        return ticketUpdateShippingFields({ data: { token, order_id: b.order_id, fields: b.fields || [] } });
      case "get_messages":
        return ticketMessages({ data: { token, ticket_id: b.ticket_id } });
      case "send_message":
        return ticketSendMessage({ data: { token, ticket_id: b.ticket_id, content: b.content } });
      case "list_tickets":
        return ticketList({ data: { token, archived: !!b.archived } });
      case "update_ticket_status":
        return ticketSetStatus({ data: { token, ticket_id: b.ticket_id, status: b.status } });
      case "archive_ticket":
        return ticketSetArchived({ data: { token, ticket_id: b.ticket_id, archived: true } });
      case "unarchive_ticket":
        return ticketSetArchived({ data: { token, ticket_id: b.ticket_id, archived: false } });
      case "toggle_verified":
        return ticketToggleVerified({ data: { token, user_id: b.user_id, verified: !!b.verified } });
      case "edit_ticket_message":
        return ticketEditMessage({ data: { token, message_id: b.message_id, content: b.content } });
      case "delete_ticket_message":
        return ticketDeleteMessage({ data: { token, message_id: b.message_id } });
      case "search_ticket_users":
        return ticketSearchUsers({ data: { token, query: b.query } });
      case "list_participants":
        return ticketListParticipants({ data: { token, ticket_id: b.ticket_id } });
      case "add_participant":
        return ticketAddParticipant({ data: { token, ticket_id: b.ticket_id, user_id: b.user_id } });
      case "remove_participant":
        return ticketRemoveParticipant({ data: { token, ticket_id: b.ticket_id, user_id: b.user_id } });
      default:
        return { success: false, error: "Action inconnue" };
    }
  };

  try {
    return { data: await run(), error: null };
  } catch (e) {
    return { data: { success: false, error: (e as Error).message }, error: null };
  }
}

/** Upload d'une image dans un ticket (route serveur multipart). */
export async function uploadTicketImage(token: string, ticketId: string, file: File) {
  const form = new FormData();
  form.append("token", token || "");
  form.append("ticket_id", ticketId);
  form.append("file", file);
  const res = await fetch("/api/public/ticket-upload", { method: "POST", body: form });
  return (await res.json()) as { success: boolean; error?: string; image_url?: string };
}
