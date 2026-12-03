import { describe, expect, it } from "vitest";
import { buildRemoteInvoiceQuery, remoteOrigin, safeRemoteId } from "./btcpay-core";

describe("Gestionnaire factures BTCPay", () => {
  it("une facture non suivie par la boutique est externe (jamais créditable)", () => {
    expect(remoteOrigin("EXT1", new Set(["SHOP1"]))).toBe("external");
    expect(remoteOrigin("SHOP1", new Set(["SHOP1"]))).toBe("shop");
  });
  it("borne la pagination à 100 et filtre les statuts inconnus", () => {
    const q = new URLSearchParams(buildRemoteInvoiceQuery({ take: 500, skip: -3, status: ["Settled", "Hack"] }));
    expect(q.get("take")).toBe("100");
    expect(q.get("skip")).toBe("0");
    expect(q.getAll("status")).toEqual(["Settled"]);
  });
  it("convertit les dates en secondes Unix", () => {
    const q = new URLSearchParams(buildRemoteInvoiceQuery({ start_date: "2026-01-01T00:00:00Z" }));
    expect(q.get("startDate")).toBe("1767225600");
  });
  it("refuse un identifiant de facture dangereux", () => {
    expect(() => safeRemoteId("../stores")).toThrow();
  });
});
