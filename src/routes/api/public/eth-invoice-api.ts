import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleEthInvoiceApi } = await import("@/lib/webhooks/eth-invoice-api.server");
  return handleEthInvoiceApi(request);
}

export const Route = createFileRoute("/api/public/eth-invoice-api")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
