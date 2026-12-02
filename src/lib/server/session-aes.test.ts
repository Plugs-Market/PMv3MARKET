import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));

async function encryptLikeStorefront(secret: string, text: string) {
  const { deriveCatalogKeyBytes } = await import("./session.server");
  const key = await crypto.subtle.importKey("raw", await deriveCatalogKeyBytes(secret), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
  const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
  return `${b64(iv)}:${b64(ct)}`;
}

describe("decryptAES (panier, Gifts, Telegram)", () => {
  beforeEach(() => vi.resetModules());
  it("relit un nom chiffré avec une clé hexadécimale de 64 caractères (VPS)", async () => {
    process.env["AES_ENCRYPTION_KEY"] = "a1".repeat(32);
    const enc = await encryptLikeStorefront(process.env["AES_ENCRYPTION_KEY"], "CALITE FARM");
    const { decryptAES } = await import("./session.server");
    expect(await decryptAES(enc)).toBe("CALITE FARM");
  });
  it("hex 64 : utilise les octets bruts, pas l'empreinte", async () => {
    const { deriveCatalogKeyBytes } = await import("./session.server");
    expect(new Uint8Array(await deriveCatalogKeyBytes("ff".repeat(32)))[0]).toBe(255);
  });
  it("clé texte : comportement inchangé (SHA-256)", async () => {
    process.env["AES_ENCRYPTION_KEY"] = "ma-cle-texte";
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ma-cle-texte")));
    const { deriveCatalogKeyBytes, decryptAES } = await import("./session.server");
    expect(new Uint8Array(await deriveCatalogKeyBytes("ma-cle-texte"))).toEqual(digest);
    expect(await decryptAES(await encryptLikeStorefront("ma-cle-texte", "Produit"))).toBe("Produit");
  });
});
