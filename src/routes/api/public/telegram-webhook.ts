import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  (await import("@/lib/server/site-origin.server")).rememberRequestOrigin(request);
  const { handleTelegramWebhook } = await import("@/lib/webhooks/telegram-webhook.server");
  return handleTelegramWebhook(request);
}

export const Route = createFileRoute("/api/public/telegram-webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
