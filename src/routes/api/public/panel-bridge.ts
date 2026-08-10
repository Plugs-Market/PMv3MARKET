import { createFileRoute } from "@tanstack/react-router";

// Anti-rejeu en mémoire (nonces vus récemment).
const seen = new Map<string, number>();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export const Route = createFileRoute("/api/public/panel-bridge")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["LICENSE_WEBHOOK_SECRET"];
        if (!secret) return json({ ok: false, error: "not_configured" }, 500);

        const signature = request.headers.get("x-license-signature");
        const timestamp = request.headers.get("x-license-timestamp");
        const nonce = request.headers.get("x-license-nonce");
        const body = await request.text();
        if (!signature || !timestamp || !nonce) return json({ ok: false, error: "unsigned" }, 401);

        const age = Math.abs(Date.now() / 1000 - Number(timestamp));
        if (!Number.isFinite(age) || age > 300) return json({ ok: false, error: "stale" }, 401);

        const now = Date.now();
        for (const [k, v] of seen) if (now - v > 600_000) seen.delete(k);
        if (seen.has(nonce)) return json({ ok: false, error: "replay" }, 401);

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
        if (expected.length !== signature.length) return json({ ok: false, error: "bad_signature" }, 401);
        let diff = 0;
        for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
        if (diff !== 0) return json({ ok: false, error: "bad_signature" }, 401);
        seen.set(nonce, now);

        const payload = JSON.parse(body) as { action: string; params?: Record<string, unknown> };
        const { BRIDGE_ACTIONS, BRIDGE_CAPABILITIES } = await import("@/lib/panel-bridge-actions.server");

        if (payload.action === "handshake") {
          return json({
            ok: true,
            data: {
              version: process.env["LICENSE_APP_VERSION"] ?? "1.0.0",
              capabilities: BRIDGE_CAPABILITIES,
            },
          });
        }

        const handler = BRIDGE_ACTIONS[payload.action];
        if (!handler) return json({ ok: false, error: "unknown_action" }, 400);

        try {
          const data = await handler(payload.params ?? {});
          return json({ ok: true, data });
        } catch (e) {
          return json({ ok: false, error: e instanceof Error ? e.message : "bridge_error" }, 500);
        }
      },
    },
  },
});
