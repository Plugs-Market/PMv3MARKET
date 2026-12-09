import { describe, it, expect } from "vitest";
import { optimizedStorageUrl } from "./supabaseImage";

describe("optimizedStorageUrl", () => {
  it("redimensionne sur Supabase hébergé", () => {
    const u = optimizedStorageUrl("https://abc.supabase.co/storage/v1/object/public/site-banners/a.jpeg", { width: 1200 });
    expect(u).toContain("/storage/v1/render/image/public/site-banners/a.jpeg");
  });
  it("garde l'adresse d'origine sur un VPS", () => {
    const raw = "https://api.fastcompany6440.app/storage/v1/object/public/site-banners/a.jpeg";
    expect(optimizedStorageUrl(raw, { width: 1200 })).toBe(raw);
  });
});
