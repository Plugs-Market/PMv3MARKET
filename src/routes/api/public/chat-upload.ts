import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/chat-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const json = (data: unknown, status = 200) =>
          new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
        try {
          const form = await request.formData();
          const auth = {
            session_token: String(form.get("session_token") || "") || undefined,
            tg_init_data: String(form.get("tg_init_data") || "") || undefined,
          };

          const toInput = async (f: File) => ({
            name: f.name,
            type: f.type,
            size: f.size,
            bytes: await f.arrayBuffer(),
          });

          const voiceRaw = form.get("voice");
          const imagesRaw = form.getAll("images").filter((v): v is File => v instanceof File);

          const m = await import("@/lib/chat/group-chat.server");
          const result = await m.handleChatUpload(auth, {
            voice: voiceRaw instanceof File ? await toInput(voiceRaw) : undefined,
            images: await Promise.all(imagesRaw.map(toInput)),
          });
          return json(result);
        } catch (e) {
          return json({ success: false, error: (e as Error).message }, 200);
        }
      },
    },
  },
});
