import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleTonInvoiceApi } = await import("@/lib/webhooks/ton-invoice-api.server");
  return handleTonInvoiceApi(request);
}

export const Route = createFileRoute("/api/public/ton-invoice-api")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
