import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleBtcInvoiceApi } = await import("@/lib/webhooks/invoice-api.server");
  return handleBtcInvoiceApi(request);
}

export const Route = createFileRoute("/api/public/invoice-api")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
