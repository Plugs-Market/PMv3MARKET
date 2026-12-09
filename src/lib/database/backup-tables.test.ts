import { describe, it, expect } from "vitest";
import expected from "@/lib/kit-schema-expected.json";
import { BACKUP_TABLES_ORDERED, BACKUP_EXCLUDED_TABLES, missingColumnFromError } from "./backup-tables";

describe("couverture de la sauvegarde", () => {
  it("chaque table du kit est sauvegardée ou exclue volontairement", () => {
    const t = (expected as any).tables;
    const names: string[] = Array.isArray(t) ? t : Object.keys(t);
    const known = new Set([...BACKUP_TABLES_ORDERED, ...BACKUP_EXCLUDED_TABLES]);
    expect(names.filter((n) => !known.has(n))).toEqual([]);
  });
});

describe("missingColumnFromError (restauration d'anciennes sauvegardes)", () => {
  it("extrait la colonne retirée du message PostgREST", () => {
    expect(
      missingColumnFromError({
        code: "PGRST204",
        message: "Could not find the 'reseller_meta' column of 'products' in the schema cache",
      }),
    ).toBe("reseller_meta");
  });

  it("ignore les autres erreurs", () => {
    expect(missingColumnFromError({ code: "23505", message: "duplicate key" })).toBeNull();
    expect(missingColumnFromError({ code: "42P01", message: "relation does not exist" })).toBeNull();
    expect(missingColumnFromError(null)).toBeNull();
  });
});
