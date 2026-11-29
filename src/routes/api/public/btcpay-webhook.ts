import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/btcpay-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        if (raw.length > 200_000) return new Response("too_large", { status: 413 });
        const m = await import("@/lib/btcpay/btcpay.server");
        const { verifyBtcpaySignature, parseWebhookEvent } = await import("@/lib/btcpay/btcpay-core");
        const cfg = await m.loadConfig();
        if (!cfg?.webhookSecret) return new Response("not_configured", { status: 503 });
        const sigOk = await verifyBtcpaySignature(raw, request.headers.get("btcpay-sig"), cfg.webhookSecret);
        if (!sigOk) {
          // Logged without the body nor any id taken from it: unsigned content is never trusted.
          const log = await m.recordWebhookEvent({ deliveryId: null, type: "", invoiceId: null, isRedelivery: false, signatureOk: false, result: "invalid_signature" });
          await m.finishWebhookEvent(log.id, "invalid_signature");
          return new Response("invalid_signature", { status: 401 });
        }
        const evt = parseWebhookEvent(raw);
        if (!evt) return new Response("bad_json", { status: 400 });
        if (evt.storeId && evt.storeId !== cfg.storeId) return new Response("wrong_store", { status: 400 });
        const log = await m.recordWebhookEvent({
          deliveryId: evt.deliveryId, type: evt.type, invoiceId: evt.invoiceId,
          isRedelivery: evt.isRedelivery, signatureOk: true, result: "received",
        });
        if (log.duplicate) return Response.json({ ok: true, duplicate: true });
        if (!evt.invoiceId) { await m.finishWebhookEvent(log.id, "ignored"); return Response.json({ ok: true, ignored: true }); }
        try {
          const r = await m.syncInvoice(evt.invoiceId, evt.type);
          await m.finishWebhookEvent(log.id, String(r["result"] ?? "synced").slice(0, 40));
          return Response.json({ ok: true, result: r["result"] ?? null });
        } catch (e) {
          console.error("btcpay webhook", e);
          await m.finishWebhookEvent(log.id, "failed", e instanceof Error ? e.message : "error");
          return new Response("sync_failed", { status: 500 });
        }
      },
    },
  },
});
