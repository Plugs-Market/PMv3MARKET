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
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extraHeaders },
  });
}

/** 4.93.0 — validité du handshake côté panel : inutile de le rejouer par écran. */
const HANDSHAKE_TTL_MS = 600_000;

const MAX_BATCH = 40;

export const Route = createFileRoute("/api/public/panel-bridge")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const started = Date.now();
        // 4.93.0 — temps serveur réel, présent y compris sur les réponses d'erreur.
        const ms = () => ({ "x-bridge-ms": String(Date.now() - started) });
        // Découverte du domaine public réel de cette boutique (remix inclus).
        (await import("@/lib/server/site-origin.server")).rememberRequestOrigin(request);
        const secret = process.env["LICENSE_WEBHOOK_SECRET"];
        if (!secret) return json({ ok: false, error: "not_configured" }, 500, ms());

        const signature = request.headers.get("x-license-signature");
        const timestamp = request.headers.get("x-license-timestamp");
        const nonce = request.headers.get("x-license-nonce");
        const body = await request.text();
        if (!signature || !timestamp || !nonce) return json({ ok: false, error: "unsigned" }, 401, ms());

        const age = Math.abs(Date.now() / 1000 - Number(timestamp));
        if (!Number.isFinite(age) || age > 300) return json({ ok: false, error: "stale" }, 401, ms());

        const now = Date.now();
        for (const [k, v] of seen) if (now - v > 600_000) seen.delete(k);
        if (seen.has(nonce)) return json({ ok: false, error: "replay" }, 401, ms());

        const enc = new TextEncoder();
        const key = await getHmacKey(secret);
        const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(timestamp + "." + body));
        const expected = Array.from(new Uint8Array(sigBuf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        if (expected.length !== signature.length) return json({ ok: false, error: "bad_signature" }, 401, ms());
        let diff = 0;
        for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
        if (diff !== 0) return json({ ok: false, error: "bad_signature" }, 401, ms());
        seen.set(nonce, now);

        const payload = JSON.parse(body) as { action: string; params?: Record<string, unknown> };
        const { signedWalletParams } = await import("@/lib/wallet/admin-attestation.server");
        const secureWalletParams = async (action: string, params: Record<string, unknown>, index = "single") => {
          const clean = signedWalletParams(action, params);
          if (/^wallet\.(btc|ltc|eth|ton)\.withdraw$/.test(action)) {
            // Authenticate replay identity from the signed message, not the unsigned nonce header.
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const digest = await crypto.subtle.digest("SHA-256", enc.encode(signature + "." + action + "." + index));
            const id = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
            const { data: claimed, error } = await supabaseAdmin.rpc("automation_lease_claim", { p_name: "wallet-request:" + id, p_seconds: 600 });
            if (error || !claimed) throw new Error("Demande de retrait déjà traitée ou contrôle anti-rejeu indisponible");
          }
          return clean;
        };
        const { BRIDGE_ACTIONS, BRIDGE_KIT_VERSION, bridgeCapabilitiesFast } = await import(
          "@/lib/panel-bridge-actions.server"
        );

        const { runBridgeAction, flushBridgeCache, bridgeMetrics, bridgeMetricsSummary } = await import(
          "@/lib/panel-bridge-cache.server"
        );

        if (payload.action === "handshake") {
          const { RESOURCES } = await import("@/lib/panel-data-schema.server");
          const schema_hash = await getSchemaHash(RESOURCES);
          const known = String(payload.params?.["schema_hash"] ?? "");
          // 4.93.4 : liaison légère — capacités déjà déclarées, aucune lecture
          // des tables métier ni inspection de ressources pendant le handshake.
          const announced = bridgeCapabilitiesFast();
          const base = {
            version: BRIDGE_KIT_VERSION,
            capabilities: announced,
            actions: Object.keys(BRIDGE_ACTIONS).sort(),
            schema_hash,
            batch: { supported: true, max: MAX_BATCH },
            cache: { supported: true, etag: true },
            handshake: { ttl_ms: HANDSHAKE_TTL_MS },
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

        // Diagnostic : actions les plus lentes observées par cet isolat.
        if (payload.action === "bridge.metrics") {
          const limit = Number(payload.params?.["limit"] ?? 20) || 20;
          return json(
            { ok: true, data: { summary: bridgeMetricsSummary(), slowest: bridgeMetrics(limit) } },
            200,
            ms(),
          );
        }

        // Purge du cache serveur du pont.
        if (payload.action === "bridge.cache.flush") {
          const prefix = payload.params?.["prefix"];
          const flushed = flushBridgeCache(typeof prefix === "string" && prefix ? prefix : undefined);
          return json({ ok: true, data: { success: true, flushed } }, 200, ms());
        }

        // Appels groupés : un seul aller-retour signé pour tout un écran.
        if (payload.action === "batch") {
          const raw = payload.params?.["calls"];
          const calls = (Array.isArray(raw) ? raw : []).slice(0, MAX_BATCH) as {
            action?: unknown;
            params?: unknown;
            key?: unknown;
            if_none_match?: unknown;
          }[];
          if (calls.length === 0) return json({ ok: false, error: "empty_batch" }, 400, ms());

          const results = await Promise.all(
            calls.map(async (call, index) => {
              const name = typeof call?.action === "string" ? call.action : "";
              const label = typeof call?.key === "string" ? call.key : name || String(index);
              const handler = name ? BRIDGE_ACTIONS[name] : undefined;
              if (!handler) return { key: label, action: name, ok: false, error: "unknown_action" };
              try {
                const r = await runBridgeAction(name, handler, await secureWalletParams(name, (call.params ?? {}) as Record<string, unknown>, String(index)));
                const known = typeof call.if_none_match === "string" ? call.if_none_match : "";
                if (r.etag && known && known === r.etag) {
                  return { key: label, action: name, ok: true, unchanged: true, etag: r.etag, cache: r.cache, ms: r.ms };
                }
                return { key: label, action: name, ok: true, data: r.data, etag: r.etag, cache: r.cache, ms: r.ms };
              } catch (e) {
                return {
                  key: label,
                  action: name,
                  ok: false,
                  error: e instanceof Error ? e.message : "bridge_error",
                };
              }
            }),
          );

          const byKey: Record<string, unknown> = {};
          const etags: Record<string, string> = {};
          for (const r of results) {
            if (!r.ok) continue;
            const withEtag = r as { key: string; etag?: string; data?: unknown; unchanged?: boolean };
            if (withEtag.etag) etags[r.key] = withEtag.etag;
            if (!withEtag.unchanged) byKey[r.key] = withEtag.data;
          }

          return json({ ok: true, data: { results, byKey, etags, ms: Date.now() - started } }, 200, ms());
        }

        const handler = BRIDGE_ACTIONS[payload.action];
        if (!handler) return json({ ok: false, error: "unknown_action" }, 400, ms());

        try {
          const params = await secureWalletParams(payload.action, (payload.params ?? {}) as Record<string, unknown>);
          const r = await runBridgeAction(payload.action, handler, params);
          const headers = { ...ms(), "x-bridge-cache": r.cache, ...(r.etag ? { "x-bridge-etag": r.etag } : {}) };
          const known = typeof params["if_none_match"] === "string" ? (params["if_none_match"] as string) : "";
          if (r.etag && known && known === r.etag) {
            return json({ ok: true, unchanged: true, etag: r.etag, cache: r.cache, ms: r.ms }, 200, headers);
          }
          return json({ ok: true, data: r.data, etag: r.etag, cache: r.cache, ms: r.ms }, 200, headers);
        } catch (e) {
          const { isServerKeyMissing, SERVER_KEY_MISSING_MESSAGE } = await import("@/lib/server/admin-client.server");
          if (isServerKeyMissing(e)) {
            return json({ ok: false, success: false, code: "server_key_missing", error: SERVER_KEY_MISSING_MESSAGE }, 503, ms());
          }
          return json({ ok: false, error: e instanceof Error ? e.message : "bridge_error" }, 500, ms());
        }
      },
    },
  },
});

