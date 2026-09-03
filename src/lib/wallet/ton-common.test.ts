import { describe, it, expect } from "vitest";
import { generateTonMemo, tonPaymentLink, TON_DECIMALS } from "./ton-common.server";

describe("ton-common", () => {
  it("génère un memo unique et lisible", () => {
    const a = generateTonMemo();
    const b = generateTonMemo();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(6);
    expect(a).toMatch(/^[A-Za-z0-9-]+$/);
  });

  it("construit un lien de paiement ton:// avec montant en nanotons et commentaire", () => {
    const link = tonPaymentLink("UQ_test_address", 1.5, "PMV2-ABC");
    expect(link.startsWith("ton://transfer/UQ_test_address")).toBe(true);
    const url = new URL(link.replace("ton://", "https://"));
    expect(url.searchParams.get("amount")).toBe(String(Math.round(1.5 * TON_DECIMALS)));
    expect(url.searchParams.get("text")).toBe("PMV2-ABC");
  });
});
