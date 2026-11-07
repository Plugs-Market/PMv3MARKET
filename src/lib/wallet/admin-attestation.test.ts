import { describe, expect, it, vi } from "vitest";
import { validateAdminAttestation, signedWalletParams, transferAdminTrust, trustedAdminConfirmation, authorizeWalletWithdrawal } from "./admin-attestation.server";
describe("confirmation serveur", () => {
  const c = { method: "webauthn", role: "admin", user_id: "00000000-0000-4000-8000-000000000001", confirmed_at: 1000 };
  it("accepte 120 secondes et 30 secondes d'avance", () => { expect(validateAdminAttestation(c, 1120).user_id).toBe(c.user_id); expect(validateAdminAttestation(c, 970).role).toBe("admin"); });
  it.each([{ ...c, method: "password" }, { ...c, role: "membre" }, { ...c, user_id: "invalid" }, { ...c, confirmed_at: 1000.5 }])("refuse les champs invalides", v => expect(() => validateAdminAttestation(v, 1000)).toThrow());
  it("refuse périmée et avance excessive", () => { expect(() => validateAdminAttestation(c, 1121)).toThrow(); expect(() => validateAdminAttestation(c, 969)).toThrow(); });
  it("le champ navigateur ne suffit pas", async () => { await expect(authorizeWalletWithdrawal({}, "id", { pmv2_admin_confirmation: c })).rejects.toThrow(); });
  it("confiance non sérialisable et absente des autres actions", () => {
    vi.spyOn(Date, "now").mockReturnValue(1000000);
    const p = signedWalletParams("wallet.eth.withdraw", { pmv2_admin_confirmation: c });
    const clone = {}; transferAdminTrust(p, clone);
    expect(trustedAdminConfirmation(clone)?.user_id).toBe(c.user_id);
    expect(trustedAdminConfirmation(JSON.parse(JSON.stringify(p)))).toBeNull();
    expect(trustedAdminConfirmation(signedWalletParams("wallet.eth.reveal_seed", { pmv2_admin_confirmation: c }))).toBeNull();
    vi.restoreAllMocks();
  });
});