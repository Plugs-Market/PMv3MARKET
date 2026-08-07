import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/discord-voice-hub")({
  server: {
    handlers: {
      OPTIONS: async () => {
        const { voiceHubCors } = await import("@/lib/webhooks/discord-voice-hub.server");
        return new Response(null, { status: 204, headers: voiceHubCors });
      },
      POST: async ({ request }) => {
        const { handleDiscordVoiceHub } = await import("@/lib/webhooks/discord-voice-hub.server");
        return handleDiscordVoiceHub(request);
      },
    },
  },
});
