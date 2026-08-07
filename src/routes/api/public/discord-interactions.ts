import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleDiscordInteractions } = await import("@/lib/webhooks/discord-interactions.server");
  return handleDiscordInteractions(request);
}

export const Route = createFileRoute("/api/public/discord-interactions")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
