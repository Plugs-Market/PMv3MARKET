/**
 * Server-only. 4.109.0 — Audit réel du schéma d'une boutique + rattrapage additif.
 *
 * Les fichiers du kit ne suffisent pas : une table ou une colonne créée sur la
 * boutique principale hors du kit n'arrivait jamais dans les remix. On compare
 * donc la VRAIE structure (public.kit_schema_columns, service_role uniquement)
 * à l'empreinte de référence kit-schema-expected.json, générée depuis la
 * boutique principale (bun scripts/kit-schema-snapshot.ts).
 *
 * Rattrapage : uniquement additif — CREATE TABLE IF NOT EXISTS (RLS activée,
 * aucun accès anon/authenticated) et ADD COLUMN IF NOT EXISTS. Jamais de DROP,
 * de changement de type ni de modification de données. Les tables propres à
 * un remix ne sont jamais touchées.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import expected from "./kit-schema-expected.json";
import { recordKitSchemaEntry, withKitSchemaLock } from "./kit-schema-install.server";

type ExpectedColumn = { name: string; type: string; nullable: boolean; default: string | null; identity: boolean; pk: boolean };
const EXPECTED = (expected as { tables: Record<string, ExpectedColumn[]> }).tables;
const REPAIR_PREFIX = "kit_repair_";

export type KitSchemaAudit = {
  success: boolean;
  state: "ok" | "incomplete" | "drift" | "unavailable";
  message: string;
  expected_tables: number;
  expected_columns: number;
  missing_tables: string[];
  missing_columns: { table: string; column: string; type: string }[];
  type_drift: { table: string; column: string; expected: string; actual: string }[];
  summary: { missing_tables: number; missing_columns: number; type_drift: number };
  checked_at: string;
};

const q = (id: string) => '"' + id.replace(/"/g, '""') + '"';
const INT_TYPES = new Set(["integer", "bigint", "smallint"]);

async function readLive(): Promise<Map<string, Map<string, string>> | { error: string }> {
  const { data, error } = await (supabaseAdmin as any).rpc("kit_schema_columns");
  if (error) return { error: String(error.message ?? error.code ?? "kit_schema_columns indisponible") };
  const live = new Map<string, Map<string, string>>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const t = String(row["table_name"]);
    if (!live.has(t)) live.set(t, new Map());
    live.get(t)!.set(String(row["column_name"]), String(row["udt_name"] ?? row["data_type"] ?? ""));
  }
  return live;
}

/** Nom court comparable entre format_type() (référence) et udt_name (réel). */
function baseType(t: string): string {
  const s = t.toLowerCase().replace(/\(.*\)/, "").trim();
  const isArray = s.endsWith("[]") || s.startsWith("_");
  const core = s.replace(/\[\]$/, "").replace(/^_/, "");
  const alias: Record<string, string> = {
    integer: "int4", int: "int4", bigint: "int8", smallint: "int2", boolean: "bool",
    "double precision": "float8", real: "float4", "character varying": "varchar",
    character: "bpchar", "timestamp with time zone": "timestamptz",
    "timestamp without time zone": "timestamp", "time without time zone": "time",
  };
  return (isArray ? "_" : "") + (alias[core] ?? core);
}

export async function auditKitSchema(): Promise<KitSchemaAudit> {
  const expectedTables = Object.keys(EXPECTED);
  const expectedColumns = expectedTables.reduce((n, t) => n + EXPECTED[t]!.length, 0);
  const base = { expected_tables: expectedTables.length, expected_columns: expectedColumns, checked_at: new Date().toISOString() };
  const live = await readLive();
  if ("error" in live) {
    return {
      ...base, success: false, state: "unavailable",
      message: `Lecture de la structure impossible (installez d'abord le fichier 0027 du kit) : ${live.error}`,
      missing_tables: [], missing_columns: [], type_drift: [],
      summary: { missing_tables: 0, missing_columns: 0, type_drift: 0 },
    };
  }
  const missing_tables: string[] = [];
  const missing_columns: KitSchemaAudit["missing_columns"] = [];
  const type_drift: KitSchemaAudit["type_drift"] = [];
  for (const t of expectedTables) {
    const cols = live.get(t);
    if (!cols) { missing_tables.push(t); continue; }
    for (const c of EXPECTED[t]!) {
      const actual = cols.get(c.name);
      if (actual === undefined) missing_columns.push({ table: t, column: c.name, type: c.type });
      else if (baseType(actual) !== baseType(c.type)) type_drift.push({ table: t, column: c.name, expected: c.type, actual });
    }
  }
  const state = missing_tables.length || missing_columns.length ? "incomplete" : type_drift.length ? "drift" : "ok";
  const message = state === "ok"
    ? "Toutes les tables et colonnes de référence sont présentes."
    : state === "drift"
      ? `Structure complète, ${type_drift.length} colonne(s) avec un type différent (information).`
      : `${missing_tables.length} table(s) et ${missing_columns.length} colonne(s) manquante(s).`;
  return {
    ...base, success: true, state, message, missing_tables, missing_columns, type_drift,
    summary: { missing_tables: missing_tables.length, missing_columns: missing_columns.length, type_drift: type_drift.length },
  };
}

function columnSql(c: ExpectedColumn, newTable: boolean, withDefault: boolean): string {
  let sql = `${q(c.name)} ${c.type}`;
  const seq = (c.default ?? "").startsWith("nextval(");
  if (newTable && (c.identity || seq) && INT_TYPES.has(c.type)) return sql + " GENERATED BY DEFAULT AS IDENTITY" + (c.pk ? "" : "");
  const hasDefault = withDefault && !!c.default && !seq;
  if (hasDefault) sql += ` DEFAULT ${c.default}`;
  if (!c.nullable && (hasDefault || (newTable && c.pk))) sql += " NOT NULL";
  return sql;
}

function createTableSql(table: string, withDefaults: boolean): string[] {
  const cols = EXPECTED[table]!;
  const pks = cols.filter((c) => c.pk).map((c) => q(c.name));
  const defs = cols.map((c) => columnSql(c, true, withDefaults));
  if (pks.length) defs.push(`PRIMARY KEY (${pks.join(", ")})`);
  const t = `public.${q(table)}`;
  return [
    `CREATE TABLE IF NOT EXISTS ${t} (${defs.join(", ")})`,
    `GRANT ALL ON ${t} TO service_role`,
    `REVOKE ALL ON ${t} FROM anon, authenticated`,
    `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`,
  ];
}

async function run(statements: string[]): Promise<string | null> {
  for (const s of statements) {
    const { error } = await (supabaseAdmin as any).rpc("exec_migration_sql", { p_sql: s });
    if (error) return `${error.code ?? ""} ${error.message ?? ""}`.trim();
  }
  return null;
}

/** Tente avec les valeurs par défaut, puis sans (fonction absente dans le remix). */
async function applyItem(key: string, build: (withDefaults: boolean) => string[]) {
  const started = Date.now();
  let sql = build(true);
  let error = await run(sql);
  if (error) {
    sql = build(false);
    const retry = await run(sql);
    error = retry ? `${error} | sans valeur par défaut : ${retry}` : null;
  }
  await recordKitSchemaEntry(REPAIR_PREFIX + key, sql.join(";\n"), !error, Date.now() - started, error ?? undefined);
  if (error) console.error(`[kit schéma] rattrapage ${key} impossible : ${error}`);
  return { key, ok: !error, error };
}

export async function repairKitSchema(options: { maxItems?: number } = {}) {
  const maxItems = Math.max(1, Math.min(25, Math.trunc(options.maxItems ?? 5)));
  const done = await withKitSchemaLock(async () => {
    const audit = await auditKitSchema();
    if (audit.state !== "incomplete") return { repaired: [] as { key: string; ok: boolean; error: string | null }[], before: audit };
    const repaired: { key: string; ok: boolean; error: string | null }[] = [];
    for (const table of audit.missing_tables) {
      if (repaired.length >= maxItems) break;
      repaired.push(await applyItem(table, (d) => createTableSql(table, d)));
    }
    for (const m of audit.missing_columns) {
      if (repaired.length >= maxItems) break;
      const col = EXPECTED[m.table]!.find((c) => c.name === m.column)!;
      repaired.push(await applyItem(`${m.table}.${m.column}`, (d) => [
        `ALTER TABLE public.${q(m.table)} ADD COLUMN IF NOT EXISTS ${columnSql(col, false, d)}`,
      ]));
    }
    return { repaired, before: audit };
  });
  const audit = await auditKitSchema();
  if (!done) return { success: false, joined: true, repaired: [], audit, message: "Une installation du schéma est déjà en cours ou le socle SQL n'est pas prêt." };
  return {
    success: done.repaired.every((r) => r.ok),
    joined: false,
    repaired: done.repaired,
    remaining: audit.summary.missing_tables + audit.summary.missing_columns,
    audit,
  };
}
