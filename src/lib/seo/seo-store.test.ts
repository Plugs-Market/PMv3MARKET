import { describe, it, expect } from "vitest";
import {
  canonicalKey,
  toCanonical,
  toColumns,
  missingColumnFromError,
  saveTolerant,
} from "./seo-store.server";

describe("seo-store", () => {
  it("traduit les colonnes courtes en clés canoniques", () => {
    expect(canonicalKey("description")).toBe("seo_meta_description");
    expect(canonicalKey("seo_meta_description")).toBe("seo_meta_description");
    const out = toCanonical({ site_title: "A", index_enabled: true, id: 1, updated_at: "x" });
    expect(out).toEqual({ seo_site_title: "A", seo_index: true });
  });

  it("traduit les clés canoniques vers la table visée", () => {
    expect(toColumns({ seo_meta_description: "d" }, "seo_settings")).toEqual({ description: "d" });
    expect(toColumns({ description: "d" }, "site_settings")).toEqual({ seo_meta_description: "d" });
  });

  it("extrait la colonne absente du message d'erreur", () => {
    expect(missingColumnFromError("Could not find the 'seo_foo' column of 'site_settings'")).toBe("seo_foo");
    expect(missingColumnFromError('column "seo_bar" of relation "x" does not exist')).toBe("seo_bar");
    expect(missingColumnFromError("boom")).toBeNull();
  });

  it("retire les colonnes absentes puis réessaie", async () => {
    const seen: Record<string, unknown>[] = [];
    const writer = async (patch: Record<string, unknown>) => {
      seen.push({ ...patch });
      if ("seo_foo" in patch) return { error: { message: "Could not find the 'seo_foo' column" } };
      return { error: null };
    };
    const { dropped } = await saveTolerant("site_settings", { seo_site_title: "A", seo_foo: 1 }, writer);
    expect(dropped).toEqual(["seo_foo"]);
    expect(seen.at(-1)).toEqual({ seo_site_title: "A" });
  });
});
