import { createFileRoute } from "@tanstack/react-router";

/**
 * Point d'entrée unique des tâches planifiées de la boutique.
 *
 * Appelé par pg_cron avec l'en-tête `x-cron-secret` dont la valeur vit dans la
 * table `app_cron_config` (générée par la base, donc propre à chaque remix).
 */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function authorize(request: Request): Promise<boolean> {
  const provided = request.headers.get("x-cron-secret") || "";
  if (!provided) return false;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await (supabaseAdmin as any)
    .from("app_cron_config")
    .select("cron_secret")
    .eq("id", 1)
    .maybeSingle();
  const expected = data?.cron_secret ? String(data.cron_secret) : "";
  if (!expected) return false;
  return timingSafeEqual(provided, expected);
}

async function run(request: Request, job: string): Promise<Response> {
  (await import("@/lib/server/site-origin.server")).rememberRequestOrigin(request);

  if (!(await authorize(request))) return json({ ok: false, error: "unauthorized" }, 401);

  if (job === "backup") {
    const { runBackup } = await import("@/lib/backup/backup.server");
    const result = await runBackup("auto", false);
    return json({ ok: true, job, result });
  }

  // File durable : reprise d'un lot de sauvegarde lancé depuis le panel.
  if (job === "backup-queue") {
    const { processBackupQueue } = await import("@/lib/backup/backup.server");
    const result = await processBackupQueue();
    return json({ ok: true, job, result });
  }

  if (job === "auto-confirm-invoices") {
    const { handleAutoConfirmInvoices } = await import("@/lib/webhooks/auto-confirm-invoices.server");
    return handleAutoConfirmInvoices(request);
  }

  if (job === "lottery-draw") {
    const { runDueLotteryDraws } = await import("@/lib/lottery/lottery.server");
    const result = await runDueLotteryDraws();
    // 4.117.0 : même cadence (5 min) pour les annonces programmées de groupe/canal.
    const { processDueTelegramChatBroadcasts } = await import("@/lib/panel-bridge-actions.server");
    const telegram_chat = await processDueTelegramChatBroadcasts().catch((e) => ({ error: String(e?.message ?? e) }));
    return json({ ok: true, job, result, telegram_chat });
  }

  if (job === "telegram-chat-broadcasts") {
    const { processDueTelegramChatBroadcasts } = await import("@/lib/panel-bridge-actions.server");
    return json({ ok: true, job, result: await processDueTelegramChatBroadcasts() });
  }

  // Automatisations Discord et purge du tchat (anciennes fonctions Supabase).
  const discordJobs: Record<string, string> = {
    "discord-announcements-tick": "runDiscordAnnouncementsTick",
    "discord-automod-scan": "runDiscordAutomodScan",
    "discord-members-tick": "runDiscordMembersTick",
    "discord-stats-tick": "runDiscordStatsTick",
    "purge-old-chat-media": "purgeOldChatMedia",
  };
  const runner = discordJobs[job];
  if (runner) {
    try {
      const mod = (await import("@/lib/cron/discord-automation.server")) as unknown as Record<string, () => Promise<unknown>>;
      return json({ ok: true, job, result: await mod[runner]!() });
    } catch (e) {
      console.error(`[cron] ${job}`, e instanceof Error ? e.message : e);
      return json({ ok: false, job, error: e instanceof Error ? e.message : String(e) }, 500);
    }
  }

  return json({ ok: false, error: "unknown_job", job }, 404);
}

export const Route = createFileRoute("/api/public/cron/$job")({
  server: {
    handlers: {
      GET: async ({ request, params }) => run(request, String(params.job || "")),
      POST: async ({ request, params }) => run(request, String(params.job || "")),
    },
  },
});
