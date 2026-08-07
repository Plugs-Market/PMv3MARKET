import { createServerFn } from "@tanstack/react-start";

const str = (v: unknown) => (typeof v === "string" ? v : "");

export const ticketCreate = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; order_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.createTicket(data.token, str(data.order_id));
  });

export const ticketGet = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; order_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.getTicket(data.token, str(data.order_id));
  });

export const ticketOrderDetails = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; order_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.getOrderDetails(data.token, str(data.order_id));
  });

export const ticketUpdateShippingFields = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; order_id: string; fields: Array<{ label: string; value: string }> }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.updateShippingFields(data.token, str(data.order_id), data.fields || []);
  });

export const ticketMessages = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; ticket_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.getMessages(data.token, str(data.ticket_id));
  });

export const ticketSendMessage = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; ticket_id: string; content: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.sendMessage(data.token, str(data.ticket_id), str(data.content));
  });

export const ticketList = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; archived?: boolean }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.listTickets(data.token, !!data.archived);
  });

export const ticketSetStatus = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; ticket_id: string; status: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.updateTicketStatus(data.token, str(data.ticket_id), str(data.status));
  });

export const ticketSetArchived = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; ticket_id: string; archived: boolean }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.setTicketArchived(data.token, str(data.ticket_id), !!data.archived);
  });

export const ticketToggleVerified = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; user_id: string; verified: boolean }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.toggleVerified(data.token, str(data.user_id), !!data.verified);
  });

export const ticketEditMessage = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; message_id: string; content: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.editTicketMessage(data.token, str(data.message_id), str(data.content));
  });

export const ticketDeleteMessage = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; message_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.deleteTicketMessage(data.token, str(data.message_id));
  });

export const ticketSearchUsers = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; query: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.searchTicketUsers(data.token, str(data.query));
  });

export const ticketListParticipants = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; ticket_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.listParticipants(data.token, str(data.ticket_id));
  });

export const ticketAddParticipant = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; ticket_id: string; user_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.addParticipant(data.token, str(data.ticket_id), str(data.user_id));
  });

export const ticketRemoveParticipant = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; ticket_id: string; user_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./support-tickets.server");
    return m.removeParticipant(data.token, str(data.ticket_id), str(data.user_id));
  });
