import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/ticket-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const json = (data: unknown, status = 200) =>
          new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
        try {
          const form = await request.formData();
          const token = String(form.get("token") || form.get("session_token") || "");
          const ticketId = String(form.get("ticket_id") || "");
          const file = form.get("file");
          if (!(file instanceof File)) return json({ success: false, error: "Fichier manquant" });

          const m = await import("@/lib/tickets/support-tickets.server");
          const result = await m.uploadTicketImage(token, ticketId, {
            name: file.name,
            type: file.type,
            size: file.size,
            bytes: await file.arrayBuffer(),
          });
          return json(result);
        } catch (e) {
          return json({ success: false, error: (e as Error).message }, 200);
        }
      },
    },
  },
});
