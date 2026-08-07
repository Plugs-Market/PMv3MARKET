import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleDiscordVerifyOAuth } = await import("@/lib/webhooks/discord-verify-oauth.server");
  return handleDiscordVerifyOAuth(request);
}

export const Route = createFileRoute("/api/public/discord-verify")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
    },
  },
});
