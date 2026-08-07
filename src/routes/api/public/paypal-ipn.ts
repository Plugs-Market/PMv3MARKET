import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handlePaypalIpn } = await import("@/lib/webhooks/paypal-ipn.server");
  return handlePaypalIpn(request);
}

export const Route = createFileRoute("/api/public/paypal-ipn")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
