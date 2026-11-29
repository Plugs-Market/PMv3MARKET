import { describe, expect, it } from "vitest";
import { decideInvoice, parseWebhookEvent } from "./btcpay-core";

describe("BTCPay — décisions de paiement", () => {
  it("crédite une facture confirmée non créditée", () => {
    expect(decideInvoice("Settled", "None", false)).toMatchObject({ credit: true, cancelOrder: false, flag: null });
  });
  it("ne crédite jamais deux fois", () => {
    expect(decideInvoice("Settled", "None", true).credit).toBe(false);
  });
  it("crédite un paiement en trop et le signale", () => {
    expect(decideInvoice("Settled", "PaidOver", false)).toMatchObject({ credit: true, flag: "overpaid" });
  });
  it("un paiement partiel n'est ni crédité ni annulé, et alerte l'admin", () => {
    expect(decideInvoice("Expired", "PaidPartial", false)).toEqual({ flag: "partial", credit: false, cancelOrder: false, alertAdmin: true });
  });
  it("un paiement en retard n'est pas annulé et alerte l'admin", () => {
    expect(decideInvoice("Expired", "PaidLate", false)).toMatchObject({ credit: false, cancelOrder: false, alertAdmin: true, flag: "late" });
  });
  it("une facture expirée sans paiement annule la commande", () => {
    expect(decideInvoice("Expired", "None", false).cancelOrder).toBe(true);
  });
});

describe("BTCPay — lecture des webhooks", () => {
  it("lit l'identifiant de livraison pour ignorer les doublons", () => {
    const e = parseWebhookEvent(JSON.stringify({ deliveryId: "Del123456", type: "InvoiceSettled", invoiceId: "Inv123456", storeId: "S", isRedelivery: true }));
    expect(e).toMatchObject({ deliveryId: "Del123456", invoiceId: "Inv123456", isRedelivery: true });
  });
  it("refuse un identifiant de facture malformé", () => {
    expect(parseWebhookEvent(JSON.stringify({ invoiceId: "x';drop" }))?.invoiceId).toBeNull();
  });
  it("refuse un corps illisible", () => {
    expect(parseWebhookEvent("pas du json")).toBeNull();
  });
});
