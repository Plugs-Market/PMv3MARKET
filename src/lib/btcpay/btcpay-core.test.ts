import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { normalizeServerUrl, validateAmount, verifyBtcpaySignature, normalizeStatus } from "./btcpay-core";

const sign = (body: string, s: string) => "sha256=" + createHmac("sha256", s).update(body).digest("hex");

describe("BTCPay", () => {
  it("accepte une signature webhook valide", async () => {
    expect(await verifyBtcpaySignature('{"a":1}', sign('{"a":1}', "sec"), "sec")).toBe(true);
  });
  it("refuse une signature avec le mauvais secret", async () => {
    expect(await verifyBtcpaySignature('{"a":1}', sign('{"a":1}', "autre"), "sec")).toBe(false);
  });
  it("refuse un corps modifié", async () => {
    expect(await verifyBtcpaySignature('{"a":2}', sign('{"a":1}', "sec"), "sec")).toBe(false);
  });
  it("refuse l'absence de signature", async () => {
    expect(await verifyBtcpaySignature("{}", null, "sec")).toBe(false);
  });
  it("exige une adresse https", () => {
    expect(normalizeServerUrl("https://btcpay.pmv2.app/")).toBe("https://btcpay.pmv2.app");
    expect(() => normalizeServerUrl("http://btcpay.pmv2.app")).toThrow();
  });
  it("refuse un montant nul ou négatif", () => {
    expect(() => validateAmount(0)).toThrow();
    expect(() => validateAmount(-5)).toThrow();
    expect(validateAmount("12.345")).toBe(12.35);
  });
  it("traite un statut inconnu comme New", () => {
    expect(normalizeStatus("Weird")).toBe("New");
  });
});

import { labelPaymentMethods } from "./btcpay-core";
describe("v2 PAY — moyens activés BTCPay", () => {
  it("liste BTC, Lightning, LTC et USDC sans doublon", () => {
    expect(labelPaymentMethods([
      { paymentMethodId: "BTC-CHAIN", enabled: true }, { paymentMethodId: "BTC-LN", enabled: true },
      { paymentMethodId: "BTC-LNURL", enabled: true }, { paymentMethodId: "LTC-CHAIN", enabled: true },
      { paymentMethodId: "USDC-ERC20", enabled: true }, { paymentMethodId: "XMR-CHAIN", enabled: false },
    ])).toEqual(["BTC", "Lightning", "LTC", "USDC"]);
  });
  it("renvoie une liste vide si la réponse est invalide", () => {
    expect(labelPaymentMethods(null)).toEqual([]);
  });
});
