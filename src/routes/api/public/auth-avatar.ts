import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/auth-avatar")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const json = (data: unknown, status = 200) =>
          new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
        try {
          const form = await request.formData();
          const sessionToken = String(form.get("session_token") || "");
          const file = form.get("avatar");
          if (!(file instanceof File)) return json({ success: false, error: "Données manquantes" });

          const m = await import("@/lib/auth/auth.server");
          const result = await m.uploadAvatar(sessionToken, {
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
