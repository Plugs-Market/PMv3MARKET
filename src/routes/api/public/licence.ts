import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/licence")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["LICENSE_WEBHOOK_SECRET"];
        if (!secret) return new Response("not_configured", { status: 500 });

        const signature = request.headers.get("x-license-signature");
        const timestamp = request.headers.get("x-license-timestamp");
        const body = await request.text();
        if (!signature || !timestamp) return new Response("unsigned", { status: 401 });

        // Anti-rejeu : 5 minutes de tolérance.
        const age = Math.abs(Date.now() / 1000 - Number(timestamp));
        if (!Number.isFinite(age) || age > 300) return new Response("stale", { status: 401 });

        const enc = new TextEncoder();
        const key = await crypto.subtle.importKey(
          "raw",
          enc.encode(secret),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        );
        const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(timestamp + "." + body));
        const expected = Array.from(new Uint8Array(sigBuf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");

        if (expected.length !== signature.length) return new Response("bad_signature", { status: 401 });
        let diff = 0;
        for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
        if (diff !== 0) return new Response("bad_signature", { status: 401 });

        const payload = JSON.parse(body) as {
          event: string;
          app: { status: string; plan: string; expires_at: string | null };
        };

        // Effet immédiat : on vide le cache pour que le prochain accès admin
        // relise le statut réel au lieu d'attendre le sondage de 5 minutes.
        const { invalidateLicenseCache } = await import("@/lib/license.server");
        invalidateLicenseCache();

        console.log("[licence]", payload.event, payload.app.status);
        return new Response("ok");
      },
    },
  },
});
