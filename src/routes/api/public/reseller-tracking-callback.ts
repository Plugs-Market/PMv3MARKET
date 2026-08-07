import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleResellerTrackingCallback } = await import("@/lib/webhooks/reseller-tracking-callback.server");
  return handleResellerTrackingCallback(request);
}

export const Route = createFileRoute("/api/public/reseller-tracking-callback")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
