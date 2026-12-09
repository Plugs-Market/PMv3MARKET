/**
 * Server-only. 4.109.0 — Audit réel du schéma d'une boutique + rattrapage additif.
 *
 * Les fichiers du kit ne suffisent pas : une table ou une colonne créée sur la
 * boutique principale hors du kit n'arrivait jamais dans les remix. On compare
 * donc la VRAIE structure (public.kit_schema_columns, service_role uniquement)
 * à l'empreinte de référence kit-schema-expected.json, générée depuis la
 * boutique principale (bun scripts/kit-schema-snapshot.ts).
 *
 * 4.110.0 : index, règles d'accès, fonctions, déclencheurs et RLS activée
 * sont aussi comparés (kit_schema_objects) et recréés à l'identique s'ils
 * manquent (kit-schema-objects.json). Un objet existant n'est jamais modifié.
 *
 * Rattrapage : uniquement additif — CREATE TABLE IF NOT EXISTS (RLS activée,
 * aucun accès anon/authenticated) et ADD COLUMN IF NOT EXISTS. Jamais de DROP,
 * de changement de type ni de modification de données. Les tables propres à
 * un remix ne sont jamais touchées.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import expected from "./kit-schema-expected.json";
import expectedObjects from "./kit-schema-objects.json";
import { recordKitSchemaEntry, withKitSchemaLock } from "./kit-schema-install.server";

type ExpectedColumn = { name: string; type: string; nullable: boolean; default: string | null; identity: boolean; pk: boolean };
const EXPECTED = (expected as { tables: Record<string, ExpectedColumn[]> }).tables;
const REPAIR_PREFIX = "kit_repair_";

/* 4.110.0 — objets propres aux tables (index, règles d'accès, fonctions,
   déclencheurs, RLS activée), repris de la boutique principale. */
type ObjectKind = "function" | "index" | "rls" | "policy" | "trigger";
type ExpectedObject = { k: ObjectKind; t: string | null; n: string; d: string; g?: string[] };
const OBJECTS = (expectedObjects as { objects: ExpectedObject[] }).objects;
// Ordre de création : une règle ou un déclencheur dépend souvent d'une fonction.
const OBJECT_ORDER: ObjectKind[] = ["function", "rls", "index", "policy", "trigger"];
const objKey = (o: { k: string; t: string | null; n: string }) => `${o.k}:${o.t ?? ""}:${o.n}`;

export type KitSchemaAudit = {
  success: boolean;
  state: "ok" | "incomplete" | "drift" | "unavailable";
  message: string;
  expected_tables: number;
  expected_columns: number;
  missing_tables: string[];
  missing_columns: { table: string; column: string; type: string }[];
  type_drift: { table: string; column: string; expected: string; actual: string }[];
  missing_objects: { kind: ObjectKind; table: string | null; name: string }[];
  expected_objects: number;
  introspection_complete: boolean;
  columns_read: number;
  /** Tables publiques hors empreinte (techniques ou propres à la boutique), jamais modifiées. */
  extra_tables: string[];
  summary: { missing_tables: number; missing_columns: number; type_drift: number; missing_objects: number;
    missing_functions: number; missing_indexes: number; missing_policies: number; missing_triggers: number; missing_rls: number };
  checked_at: string;
};

const q = (id: string) => '"' + id.replace(/"/g, '""') + '"';
const INT_TYPES = new Set(["integer", "bigint", "smallint"]);

/** 4.110.1 — la base renvoie au plus 1000 lignes : lecture par pages jusqu'à la fin. */
async function readAll(fn: string): Promise<{ rows: Record<string, unknown>[] } | { error: string }> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; from < 200000; from += 1000) {
    const { data, error } = await (supabaseAdmin as any).rpc(fn).range(from, from + 999);
    if (error) return { error: String(error.message ?? error.code ?? `${fn} indisponible`) };
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < 1000) return { rows };
  }
  return { error: `${fn} : lecture incomplète` };
}

type LiveColumns = Map<string, Map<string, string>> & { columnsRead?: number };

async function readLive(): Promise<LiveColumns | { error: string }> {
  const res = await readAll("kit_schema_columns");
  if ("error" in res) return res;
  const data = res.rows;
  const live = new Map<string, Map<string, string>>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const t = String(row["table_name"]);
    if (!live.has(t)) live.set(t, new Map());
    live.get(t)!.set(String(row["column_name"]), String(row["udt_name"] ?? row["data_type"] ?? ""));
  }
  (live as LiveColumns).columnsRead = data.length;
  return live;
}

/** Nom court comparable entre format_type() (référence) et udt_name (réel). */
async function readLiveObjects(): Promise<Set<string> | { error: string }> {
  const res = await readAll("kit_schema_objects");
  if ("error" in res) return res;
  const data = res.rows;
  const set = new Set<string>();
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    set.add(objKey({ k: String(r["kind"]), t: r["table_name"] == null ? null : String(r["table_name"]), n: String(r["name"]) }));
  }
  return set;
}

function emptySummary() {
  return { missing_tables: 0, missing_columns: 0, type_drift: 0, missing_objects: 0,
    missing_functions: 0, missing_indexes: 0, missing_policies: 0, missing_triggers: 0, missing_rls: 0 };
}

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
  const base = { expected_tables: expectedTables.length, expected_columns: expectedColumns, expected_objects: OBJECTS.length, checked_at: new Date().toISOString(), introspection_complete: false, columns_read: 0, extra_tables: [] as string[] };
  const [live, liveObjects] = await Promise.all([readLive(), readLiveObjects()]);
  if ("error" in live) {
    return {
      ...base, success: false, state: "unavailable",
      message: `Lecture de la structure impossible (installez d'abord le fichier 0027 du kit) : ${live.error}`,
      missing_tables: [], missing_columns: [], type_drift: [], missing_objects: [],
      summary: emptySummary(),
    };
  }
  if ("error" in liveObjects) {
    return {
      ...base, success: false, state: "unavailable",
      message: `Lecture des index/règles/fonctions impossible (installez d'abord le fichier 0028 du kit) : ${liveObjects.error}`,
      missing_tables: [], missing_columns: [], type_drift: [], missing_objects: [],
      summary: emptySummary(),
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
  const missing_objects: KitSchemaAudit["missing_objects"] = [];
  for (const kind of OBJECT_ORDER) {
    for (const o of OBJECTS) if (o.k === kind && !liveObjects.has(objKey(o))) missing_objects.push({ kind, table: o.t, name: o.n });
  }
  const byKind = (k: ObjectKind) => missing_objects.filter((o) => o.kind === k).length;
  const state = missing_tables.length || missing_columns.length || missing_objects.length ? "incomplete" : type_drift.length ? "drift" : "ok";
  const message = state === "ok"
    ? "Toutes les tables, colonnes, index, règles d'accès, fonctions et déclencheurs de référence sont présents."
    : state === "drift"
      ? `Structure complète, ${type_drift.length} colonne(s) avec un type différent (information).`
      : `${missing_tables.length} table(s), ${missing_columns.length} colonne(s) et ${missing_objects.length} objet(s) (index, règles, fonctions, déclencheurs) manquant(s).`;
  return {
    ...base, introspection_complete: true, columns_read: live.columnsRead ?? 0,
    extra_tables: [...live.keys()].filter((t) => !EXPECTED[t]).sort(), success: true, state, message, missing_tables, missing_columns, type_drift, missing_objects,
    summary: {
      missing_tables: missing_tables.length, missing_columns: missing_columns.length, type_drift: type_drift.length,
      missing_objects: missing_objects.length, missing_functions: byKind("function"), missing_indexes: byKind("index"),
      missing_policies: byKind("policy"), missing_triggers: byKind("trigger"), missing_rls: byKind("rls"),
    },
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

function objectSql(o: ExpectedObject): string[] {
  if (o.k !== "function") return [o.d];
  const sig = `public.${o.n.replace(/^([^(]+)/, (m) => q(m))}`;
  const grants = (o.g ?? ["PUBLIC"]).filter((r) => r !== "postgres");
  return [
    o.d,
    `REVOKE ALL ON FUNCTION ${sig} FROM PUBLIC, anon, authenticated`,
    ...grants.map((r) => `GRANT EXECUTE ON FUNCTION ${sig} TO ${r}`),
  ];
}

/** Éléments déjà en échec : repoussés en fin de file pour ne pas bloquer les autres. */
async function failedRepairKeys(): Promise<Set<string>> {
  const { data } = await (supabaseAdmin as any).from("schema_migrations").select("filename")
    .like("filename", REPAIR_PREFIX + "%").eq("status", "failed");
  return new Set(((data ?? []) as { filename: string }[]).map((r) => r.filename.slice(REPAIR_PREFIX.length)));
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
    const failed = await failedRepairKeys();
    const pending = audit.missing_objects
      .map((m) => OBJECTS.find((o) => o.k === m.kind && o.t === m.table && o.n === m.name)!)
      .filter(Boolean);
    const ordered = [...pending.filter((o) => !failed.has(objKey(o))), ...pending.filter((o) => failed.has(objKey(o)))];
    for (const o of ordered) {
      if (repaired.length >= maxItems) break;
      repaired.push(await applyItem(objKey(o), () => objectSql(o)));
    }
    return { repaired, before: audit };
  });
  const audit = await auditKitSchema();
  if (!done) return { success: false, joined: true, repaired: [], audit, message: "Une installation du schéma est déjà en cours ou le socle SQL n'est pas prêt." };
  return {
    success: done.repaired.every((r) => r.ok),
    joined: false,
    repaired: done.repaired,
    remaining: audit.summary.missing_tables + audit.summary.missing_columns + audit.summary.missing_objects,
    audit,
  };
}
