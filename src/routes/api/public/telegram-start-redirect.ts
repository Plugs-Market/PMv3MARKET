import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleTelegramStartRedirect } = await import("@/lib/webhooks/telegram-start-redirect.server");
  return handleTelegramStartRedirect(request);
}

export const Route = createFileRoute("/api/public/telegram-start-redirect")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
