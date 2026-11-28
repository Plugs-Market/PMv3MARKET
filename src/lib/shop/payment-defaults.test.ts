import { describe, expect, it } from "vitest";
import { DEFAULT_PAYMENT_METHODS } from "./payment-defaults";

describe("paiements des nouvelles boutiques sans wallet", () => {
  it.each(["btc", "ltc", "eth", "ton", "pcs", "paypal_ff", "btcpay"])("désactive %s initialement", (code) => {
    const method = DEFAULT_PAYMENT_METHODS.find((m) => m.code === code);
    expect(method?.is_enabled).toBe(false);
  });
});