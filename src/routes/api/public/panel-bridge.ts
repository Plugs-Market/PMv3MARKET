import { createFileRoute } from "@tanstack/react-router";

// Anti-rejeu en mémoire (nonces vus récemment).
const seen = new Map<string, number>();

// Clé HMAC importée une seule fois par isolat (évite un importKey par requête).
let hmacKeyPromise: Promise<CryptoKey> | null = null;
let hmacKeySecret = "";
function getHmacKey(secret: string) {
  if (!hmacKeyPromise || hmacKeySecret !== secret) {
    hmacKeySecret = secret;
    hmacKeyPromise = crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
  }
  return hmacKeyPromise;
}

// Empreinte du schéma : calculée une fois, sert au handshake incrémental.
let schemaHashPromise: Promise<string> | null = null;
function getSchemaHash(resources: unknown) {
  if (!schemaHashPromise) {
    schemaHashPromise = crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(JSON.stringify(resources)))
      .then((buf) =>
        Array.from(new Uint8Array(buf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join(""),
      );
  }
  return schemaHashPromise;
}

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...extraHeaders },
  });
}

const MAX_BATCH = 40;

export const Route = createFileRoute("/api/public/panel-bridge")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const started = Date.now();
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
        const key = await getHmacKey(secret);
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
        const { BRIDGE_ACTIONS, BRIDGE_CAPABILITIES, BRIDGE_KIT_VERSION } = await import(
          "@/lib/panel-bridge-actions.server"
        );

        const ms = () => ({ "x-bridge-ms": String(Date.now() - started) });

        if (payload.action === "handshake") {
          const { RESOURCES } = await import("@/lib/panel-data-schema.server");
          const schema_hash = await getSchemaHash(RESOURCES);
          const known = String(payload.params?.["schema_hash"] ?? "");
          const base = {
            version: BRIDGE_KIT_VERSION,
            capabilities: BRIDGE_CAPABILITIES,
            actions: BRIDGE_CAPABILITIES,
            schema_hash,
            batch: { supported: true, max: MAX_BATCH },
          };

          // Handshake incrémental : le panel connaît déjà ce schéma → réponse légère.
          if (known && known === schema_hash) {
            return json({ ok: true, data: { ...base, schema_unchanged: true } }, 200, ms());
          }

          const resourceList = Object.entries(RESOURCES).map(([name, def]) => ({
            name,
            table: def.table,
            readable: def.readable,
            writable: def.writable,
            incrementable: def.incrementable ?? [],
            searchColumns: def.searchColumns ?? (def.searchColumn ? [def.searchColumn] : []),
            deletable: def.deletable ?? false,
            encrypted: def.encrypted ?? [],
          }));
          return json(
            {
              ok: true,
              data: {
                ...base,
                schema_unchanged: false,
                resources: resourceList,
                resourceNames: resourceList.map((r) => r.name),
                schema: RESOURCES,
              },
            },
            200,
            ms(),
          );
        }

        // Appels groupés : un seul aller-retour signé pour tout un écran.
        if (payload.action === "batch") {
          const raw = payload.params?.["calls"];
          const calls = (Array.isArray(raw) ? raw : []).slice(0, MAX_BATCH) as {
            action?: unknown;
            params?: unknown;
            key?: unknown;
          }[];
          if (calls.length === 0) return json({ ok: false, error: "empty_batch" }, 400, ms());

          const results = await Promise.all(
            calls.map(async (call, index) => {
              const name = typeof call?.action === "string" ? call.action : "";
              const label = typeof call?.key === "string" ? call.key : name || String(index);
              const handler = name ? BRIDGE_ACTIONS[name] : undefined;
              if (!handler) return { key: label, action: name, ok: false, error: "unknown_action" };
              const t0 = Date.now();
              try {
                const data = await handler((call.params ?? {}) as Record<string, unknown>);
                return { key: label, action: name, ok: true, data, ms: Date.now() - t0 };
              } catch (e) {
                return {
                  key: label,
                  action: name,
                  ok: false,
                  error: e instanceof Error ? e.message : "bridge_error",
                  ms: Date.now() - t0,
                };
              }
            }),
          );

          const byKey: Record<string, unknown> = {};
          for (const r of results) if (r.ok) byKey[r.key] = (r as { data: unknown }).data;

          return json({ ok: true, data: { results, byKey, ms: Date.now() - started } }, 200, ms());
        }

        const handler = BRIDGE_ACTIONS[payload.action];
        if (!handler) return json({ ok: false, error: "unknown_action" }, 400, ms());

        try {
          const data = await handler(payload.params ?? {});
          return json({ ok: true, data }, 200, ms());
        } catch (e) {
          return json({ ok: false, error: e instanceof Error ? e.message : "bridge_error" }, 500, ms());
        }
      },
    },
  },
});
