import { describe, it, expect } from "vitest";
import expected from "@/lib/kit-schema-expected.json";
import { BACKUP_TABLES_ORDERED, BACKUP_EXCLUDED_TABLES } from "./backup-tables";

describe("couverture de la sauvegarde", () => {
  it("chaque table du kit est sauvegardée ou exclue volontairement", () => {
    const t = (expected as any).tables;
    const names: string[] = Array.isArray(t) ? t : Object.keys(t);
    const known = new Set([...BACKUP_TABLES_ORDERED, ...BACKUP_EXCLUDED_TABLES]);
    expect(names.filter((n) => !known.has(n))).toEqual([]);
  });
});
