import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleDiscordVerifyOAuth } = await import("@/lib/webhooks/discord-verify-oauth.server");
  return handleDiscordVerifyOAuth(request);
}

/**
 * POST interne : relance du runner de pull-in Discord.
 * Protégé par l'en-tête X-Pull-Internal (clé service role), jamais exposé au client.
 */
async function runInternal(request: Request): Promise<Response> {
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"] || "";
  const provided = request.headers.get("x-pull-internal") || "";
  if (!key || provided !== key) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  let body: any = null;
  try { body = await request.json(); } catch { body = null; }
  const jobId = String(body?.job_id || "");
  if (!jobId) {
    return new Response(JSON.stringify({ error: "job_id requis" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  const { continuePullJob } = await import("@/lib/discord-verify/discord-verify.server");
  await continuePullJob(jobId);
  return new Response(JSON.stringify({ continued: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

export const Route = createFileRoute("/api/public/discord-verify")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => runInternal(request),
    },
  },
});
