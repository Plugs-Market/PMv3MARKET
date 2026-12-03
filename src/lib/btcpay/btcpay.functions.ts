import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const createBtcpayRecharge = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ session_token: z.string().min(10).max(500), amount_eur: z.number().min(1).max(10000), return_url: z.string().url().max(500).optional() }).parse(d))
  .handler(async ({ data }) => {
    const { resolveSessionUser } = await import("@/lib/server/session.server");
    const user = await resolveSessionUser(data.session_token);
    if (!user) return { success: false as const, error: "Session expirée" };
    const s = await import("./btcpay.server");
    if (!(await s.isBtcpayEnabled())) return { success: false as const, error: "BTCPay n'est pas disponible" };
    try {
      const inv = await s.createBtcpayInvoice({ kind: "recharge", userId: user.id, amountEur: data.amount_eur, redirectUrl: data.return_url ?? null });
      return { success: true as const, invoice_id: inv.id, checkout_link: inv.checkout_link };
    } catch (e) {
      console.error("btcpay recharge", e);
      return { success: false as const, error: "Impossible de créer la facture BTCPay" };
    }
  });

export const getBtcpayInvoiceStatus = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ session_token: z.string().min(10).max(500), invoice_id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { resolveSessionUser } = await import("@/lib/server/session.server");
    const user = await resolveSessionUser(data.session_token);
    if (!user) return { success: false as const, error: "Session expirée" };
    const { userInvoiceStatus } = await import("./btcpay.server");
    try { return { success: true as const, ...(await userInvoiceStatus(user.id, data.invoice_id)) }; }
    catch { return { success: false as const, error: "Facture introuvable" }; }
  });

/** Public: labels of the payment methods enabled on the shop's BTCPay store (no secrets). */
export const getV2PayMethods = createServerFn({ method: "POST" }).handler(async () => {
  const { listStorePaymentMethods } = await import("./btcpay.server");
  return { methods: await listStorePaymentMethods() };
});

/** Resume payment of the user's own pending v2 PAY order (only New/Processing invoices). */
export const resumeBtcpayOrderPayment = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ session_token: z.string().min(10).max(500), order_id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { resolveSessionUser } = await import("@/lib/server/session.server");
    const user = await resolveSessionUser(data.session_token);
    if (!user) return { success: false as const, error: "Session expirée" };
    const { resumeUserOrderInvoice } = await import("./btcpay.server");
    try { return await resumeUserOrderInvoice(user.id, data.order_id); }
    catch (e) { console.error("btcpay resume", e); return { success: false as const, error: "Impossible de reprendre le paiement" }; }
  });
