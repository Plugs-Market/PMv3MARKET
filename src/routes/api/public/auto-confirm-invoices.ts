import { createFileRoute } from "@tanstack/react-router";

async function run(request: Request): Promise<Response> {
  const { handleAutoConfirmInvoices } = await import("@/lib/webhooks/auto-confirm-invoices.server");
  return handleAutoConfirmInvoices(request);
}

export const Route = createFileRoute("/api/public/auto-confirm-invoices")({
  server: {
    handlers: {
      GET: async ({ request }) => run(request),
      POST: async ({ request }) => run(request),
      OPTIONS: async ({ request }) => run(request),
    },
  },
});
