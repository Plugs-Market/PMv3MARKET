import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  (await import("@/lib/server/site-origin.server")).rememberRequestOrigin(request);
  const { handleTelegramSupportWebhook } = await import("@/lib/webhooks/telegram-support-webhook.server");
  return handleTelegramSupportWebhook(request);
}

export const Route = createFileRoute("/api/public/telegram-support-webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
