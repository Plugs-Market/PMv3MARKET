import { createFileRoute } from "@tanstack/react-router";

// Kit 4.99.0 — enregistrement de la fiche appareil (silencieux, jamais bloquant).
export const Route = createFileRoute("/api/public/session-device")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
          const src = body["source"];
          const source = src === "telegram" || src === "discord" ? src : "site";
          const { recordSessionDevice } = await import("@/lib/server/session-device.server");
          const r = await recordSessionDevice({
            source,
            device: body["device"],
            ip: (await import("@/lib/prefer-ipv4")).preferIpv4(request.headers.get("cf-connecting-ip"), body["ipv4"]),
            userAgent: request.headers.get("user-agent") ?? "",
            initData: request.headers.get("x-telegram-init-data") ?? "",
            sessionToken: body["session_token"],
          });
          return Response.json(r);
        } catch {
          return Response.json({ ok: false });
        }
      },
    },
  },
});
