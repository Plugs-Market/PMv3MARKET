import { describe, expect, it } from "vitest";
import { DEFAULT_PAYMENT_METHODS } from "./payment-defaults";
import { isRetiredPaymentMethod } from "./retired-payment-methods";

describe("paiements des nouvelles boutiques", () => {
  it.each(["pcs", "paypal_ff", "btcpay"])("désactive %s initialement", (code) => {
    expect(DEFAULT_PAYMENT_METHODS.find((m) => m.code === code)?.is_enabled).toBe(false);
  });
  it.each(["btc", "ltc", "eth", "ton"])("ne propose plus %s (v2 PAY uniquement)", (code) => {
    expect(DEFAULT_PAYMENT_METHODS.some((m) => m.code === code)).toBe(false);
    expect(isRetiredPaymentMethod(code)).toBe(true);
  });
  it("garde v2 PAY actif possible", () => {
    expect(isRetiredPaymentMethod("btcpay")).toBe(false);
  });
});
