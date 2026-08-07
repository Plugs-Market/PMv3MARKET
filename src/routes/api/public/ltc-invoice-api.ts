import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleLtcInvoiceApi } = await import("@/lib/webhooks/ltc-invoice-api.server");
  return handleLtcInvoiceApi(request);
}

export const Route = createFileRoute("/api/public/ltc-invoice-api")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
