/**
 * Déclenchement des webhooks plugins (server-only).
 * Port de l'action `fire_event` de l'edge function `plugin-api` vers
 * TanStack Start : plus d'aller-retour HTTP interne ni de service role key
 * transportée dans un header.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { safeFetch } from "@/lib/server/reseller-guard.server";

const db = () => supabaseAdmin as any;

async function signPayload(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Envoie l'événement à tous les webhooks actifs (plugins actifs uniquement). */
export async function fireWebhooks(
  eventName: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const { data: webhooks } = await db()
    .from("plugin_webhooks")
    .select("id, url, secret, plugin_id")
    .eq("event_name", eventName)
    .eq("is_active", true);

  if (!webhooks || webhooks.length === 0) return;

  const pluginIds = [...new Set(webhooks.map((w: any) => w.plugin_id))];
  const { data: plugins } = await db()
    .from("plugins")
    .select("id")
    .in("id", pluginIds)
    .eq("is_active", true);
  const activePluginIds = new Set((plugins || []).map((p: any) => p.id));

  const body = JSON.stringify({
    event: eventName,
    data: payload,
    timestamp: new Date().toISOString(),
  });

  for (const wh of webhooks as any[]) {
    if (!activePluginIds.has(wh.plugin_id)) continue;
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (wh.secret) headers["X-Webhook-Signature"] = await signPayload(body, wh.secret);

      const resp = await safeFetch(wh.url, { method: "POST", headers, body, timeoutMs: 10000 });
      const respBody = await resp.text().catch(() => "");

      await db().from("plugin_webhook_logs").insert({
        webhook_id: wh.id,
        event_name: eventName,
        payload,
        response_status: resp.status,
        response_body: respBody.slice(0, 1000),
      });
      await db()
        .from("plugin_webhooks")
        .update({
          last_triggered_at: new Date().toISOString(),
          last_status: resp.status,
          ...(resp.ok ? { failure_count: 0 } : {}),
        })
        .eq("id", wh.id);

      if (!resp.ok) {
        const { data: current } = await db()
          .from("plugin_webhooks")
          .select("failure_count")
          .eq("id", wh.id)
          .maybeSingle();
        if (current) {
          await db()
            .from("plugin_webhooks")
            .update({ failure_count: (current.failure_count || 0) + 1 })
            .eq("id", wh.id);
        }
      }
    } catch (e) {
      await db().from("plugin_webhook_logs").insert({
        webhook_id: wh.id,
        event_name: eventName,
        payload,
        response_status: 0,
        response_body: (e as Error).message,
      });
    }
  }
}

/** Variante "fire-and-forget" : ne bloque jamais l'appelant. */
export function firePluginEvent(eventName: string, payload: Record<string, unknown>): void {
  void fireWebhooks(eventName, payload).catch(() => {});
}
