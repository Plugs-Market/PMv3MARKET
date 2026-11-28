import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/btcpay-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        if (raw.length > 200_000) return new Response("too_large", { status: 413 });
        const { loadConfig, syncInvoice } = await import("@/lib/btcpay/btcpay.server");
        const { verifyBtcpaySignature } = await import("@/lib/btcpay/btcpay-core");
        const cfg = await loadConfig();
        if (!cfg?.webhookSecret) return new Response("not_configured", { status: 503 });
        if (!(await verifyBtcpaySignature(raw, request.headers.get("btcpay-sig"), cfg.webhookSecret))) {
          return new Response("invalid_signature", { status: 401 });
        }
        let evt: { type?: string; invoiceId?: string; storeId?: string };
        try { evt = JSON.parse(raw); } catch { return new Response("bad_json", { status: 400 }); }
        if (evt.storeId && evt.storeId !== cfg.storeId) return new Response("wrong_store", { status: 400 });
        if (!evt.invoiceId || !/^[A-Za-z0-9_-]{6,64}$/.test(evt.invoiceId)) return Response.json({ ok: true, ignored: true });
        try {
          const r = await syncInvoice(evt.invoiceId, String(evt.type ?? "").slice(0, 64));
          return Response.json({ ok: true, result: r["result"] ?? null });
        } catch (e) {
          console.error("btcpay webhook", e);
          return new Response("sync_failed", { status: 500 });
        }
      },
    },
  },
});
