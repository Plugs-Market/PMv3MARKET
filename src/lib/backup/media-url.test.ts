import { describe, it, expect } from "vitest";
import { rewriteStorageUrls, rewriteValue } from "./media-url";

const NEW = "https://shop.example.fr";
describe("réécriture des adresses de médias", () => {
  it("remplace l'ancien stockage par celui de la boutique", () => {
    expect(rewriteStorageUrls("https://old.supabase.co/storage/v1/object/public/banners/a.jpg", NEW))
      .toBe("https://shop.example.fr/storage/v1/object/public/banners/a.jpg");
  });
  it("ne touche pas aux adresses externes", () => {
    expect(rewriteStorageUrls("https://youtube.com/watch?v=1", NEW)).toBe("https://youtube.com/watch?v=1");
  });
  it("traite les listes de vidéos", () => {
    expect(rewriteValue(["https://a.b/storage/v1/object/public/v/x.mp4"], NEW))
      .toEqual(["https://shop.example.fr/storage/v1/object/public/v/x.mp4"]);
  });
});
