import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/website-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const json = (data: unknown, status = 200) =>
          new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
        try {
          const form = await request.formData();
          const token = String(form.get("session_token") || form.get("token") || "");
          const action = String(form.get("action") || "");
          const label = String(form.get("label") || "");
          const file = form.get("file");
          if (!(file instanceof File)) return json({ success: false, error: "Fichier manquant" });

          const m = await import("@/lib/website/website-admin.server");
          const result = await m.handleWebsiteUpload(token, {
            action,
            name: file.name,
            type: file.type,
            size: file.size,
            bytes: await file.arrayBuffer(),
            label,
          });
          return json(result);
        } catch (e) {
          return json({ success: false, error: (e as Error).message });
        }
      },
    },
  },
});
