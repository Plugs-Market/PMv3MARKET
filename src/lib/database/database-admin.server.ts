/**
 * Export / import de la base (portage fidèle de l'edge function `admin-database`).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import {
  BACKUP_EXPORTABLE_TABLES,
  BACKUP_TABLES_ORDERED,
  BACKUP_MAX_CHUNK,
  backupPurgeKey,
  isMissingTableError,
  missingColumnFromError,
} from "./backup-tables";

const EXPORTABLE_TABLES = BACKUP_EXPORTABLE_TABLES;

const importOrder = BACKUP_TABLES_ORDERED;


async function handleExportDB(supabase: any) {
  const dump: Record<string, any[]> = {};
  const skipped: string[] = [];
  let totalRows = 0;
  for (const table of EXPORTABLE_TABLES) {
    const { data: rows, error } = await supabase.from(table).select("*");
    if (error) {
      if (isMissingTableError(error)) {
        skipped.push(table);
        continue;
      }
      console.error(`Export error on ${table}:`, error.message);
      dump[table] = [];
    } else {
      dump[table] = rows || [];
      totalRows += dump[table].length;
    }
  }
  return {
    success: true,
    data: dump,
    exported_at: new Date().toISOString(),
    summary: { tables_exported: Object.keys(dump).length, tables_skipped: skipped, total_rows: totalRows },
  };
}


/** Vide une table en s'adaptant au type de sa clé (uuid, entier, texte). */
async function purgeSingleTable(supabase: any, table: string) {
  const key = backupPurgeKey(table);
  const { error } = await supabase
    .from(table)
    .delete()
    .neq(key, "00000000-0000-0000-0000-000000000000");
  if (!error) return;
  if (isMissingTableError(error)) return;
  const { error: err2 } = await supabase.from(table).delete().gte(key, 0);
  if (!err2) return;
  const { error: err3 } = await supabase.from(table).delete().not(key, "is", null);
  if (err3) console.error(`Delete error on ${table}:`, err3.message);
}

async function handleImportDB(supabase: any, data: any) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { success: false, error: "Données invalides" };
  }
  const results: Record<string, { deleted: number; inserted: number; error?: string }> = {};
  for (const table of [...importOrder].reverse()) {
    if (!data[table]) continue;
    await purgeSingleTable(supabase, table);
  }

  // Liste blanche : seules les colonnes réelles de chaque table sont importées.
  const allowed = new Map<string, Set<string>>();
  const { data: cols } = await supabase.rpc("kit_schema_columns");
  for (const c of (cols ?? []) as any[]) {
    if (!allowed.has(c.table_name)) allowed.set(c.table_name, new Set());
    allowed.get(c.table_name)!.add(c.column_name);
  }
  for (const table of importOrder) {
    const cset = allowed.get(table);
    const raw = data[table];
    const rows = Array.isArray(raw) && cset
      ? raw.filter((r: any) => r && typeof r === "object" && !Array.isArray(r))
          .map((r: any) => Object.fromEntries(Object.entries(r).filter(([k]) => cset.has(k))))
      : null;
    if (!rows || rows.length === 0) {
      results[table] = { deleted: 0, inserted: 0 };
      continue;
    }
    let inserted = 0;
    let errMsg: string | undefined;
    for (let i = 0; i < rows.length; i += 500) {
      const batch = rows.slice(i, i + 500);
      const { error } = await supabase.from(table).insert(batch);
      if (error) {
        console.error(`Insert error on ${table}:`, error.message);
        errMsg = error.message;
      } else {
        inserted += batch.length;
      }
    }
    results[table] = { deleted: rows.length, inserted, error: errMsg };
  }
  return { success: true, results };
}

export async function handleDatabaseAction(body: Record<string, any>) {
  await requireAdmin(body?.token);
  const supabase = supabaseAdmin as any;
  const action = String(body?.action || "");

  if (action === "export") return handleExportDB(supabase);
  if (action === "import") return handleImportDB(supabase, body?.data);
  return { success: false, error: "Action inconnue" };
}

/* ------------------------------------------------------------------------ */
/* Accès par tranches (utilisé par le pont de pilotage à distance).          */
/* Les appelants sont déjà authentifiés par la signature du pont.            */
/* ------------------------------------------------------------------------ */

export const DB_EXPORTABLE_TABLES = EXPORTABLE_TABLES as readonly string[];
export const DB_IMPORT_ORDER = importOrder as readonly string[];
export const DB_MAX_CHUNK = BACKUP_MAX_CHUNK;

export function isExportableTable(table: unknown): table is string {
  return typeof table === "string" && EXPORTABLE_TABLES.includes(table);
}

/**
 * Liste blanche + volumétrie de chaque table (tables absentes ignorées).
 *
 * 4.93.0 : une SEULE requête d'agrégat (public.kit_table_stats, basée sur
 * pg_class / pg_stat_user_tables) au lieu d'un count(*) par table, qui faisait
 * dépasser la limite de temps du pont. Repli sur l'ancien comptage exact
 * uniquement si la fonction d'inventaire n'est pas encore installée.
 */
export async function listExportableTables() {
  const supabase = supabaseAdmin as any;

  const { data: stats, error: statsError } = await supabase.rpc("kit_table_stats");
  if (!statsError && Array.isArray(stats)) {
    const byName = new Map<string, { rows: number; bytes: number }>();
    for (const row of stats as Record<string, unknown>[]) {
      byName.set(String(row["table_name"]), {
        rows: Number(row["row_estimate"]) || 0,
        bytes: Number(row["total_bytes"]) || 0,
      });
    }
    const tables: { table: string; rows: number; bytes: number }[] = [];
    const missing: string[] = [];
    for (const t of EXPORTABLE_TABLES) {
      const hit = byName.get(t);
      if (!hit) {
        missing.push(t);
        continue;
      }
      tables.push({ table: t, rows: hit.rows, bytes: hit.bytes });
    }
    return {
      tables,
      missing,
      total_rows: tables.reduce((s, t) => s + t.rows, 0),
      total_bytes: tables.reduce((s, t) => s + t.bytes, 0),
      estimated: true,
      import_order: DB_IMPORT_ORDER,
      max_chunk: DB_MAX_CHUNK,
    };
  }

  const tables: { table: string; rows: number }[] = [];
  const missing: string[] = [];
  for (const t of EXPORTABLE_TABLES) {
    const { count, error } = await supabase.from(t).select("*", { count: "exact", head: true });
    if (error) {
      if (isMissingTableError(error)) missing.push(t);
      else tables.push({ table: t, rows: 0 });
      continue;
    }
    tables.push({ table: t, rows: count || 0 });
  }
  return {
    tables,
    missing,
    total_rows: tables.reduce((s, t) => s + t.rows, 0),
    estimated: false,
    import_order: DB_IMPORT_ORDER,
    max_chunk: DB_MAX_CHUNK,
  };
}


/** Renvoie une tranche d'une table exportable. */
export async function exportTableChunk(table: string, offset: number, limit: number) {
  if (!isExportableTable(table)) throw new Error("table_not_allowed");
  const size = Math.max(1, Math.min(DB_MAX_CHUNK, Math.floor(limit) || DB_MAX_CHUNK));
  const from = Math.max(0, Math.floor(offset) || 0);
  const supabase = supabaseAdmin as any;
  const { data, error } = await supabase.from(table).select("*").range(from, from + size - 1);
  if (error) throw new Error(error.message);
  const rows = data || [];
  return { table, offset: from, limit: size, rows, count: rows.length, done: rows.length < size };
}

/** Purge les tables fournies, dans l'ordre inverse des dépendances. */
export async function purgeTablesForImport(tables: string[]) {
  const allowed = tables.filter(isExportableTable);
  const supabase = supabaseAdmin as any;
  const purged: string[] = [];
  for (const table of [...DB_IMPORT_ORDER].reverse()) {
    if (!allowed.includes(table)) continue;
    await purgeSingleTable(supabase, table);
    purged.push(table);
  }

  return { purged };
}

/**
 * Insère un lot de lignes dans une table exportable.
 *
 * Compatibilité avec les sauvegardes d'anciennes versions (PMv2) : une table
 * qui n'existe plus est ignorée, et une colonne supprimée depuis est retirée
 * des lignes avant l'insertion (au lieu de rejeter tout le lot).
 */
export async function importTableChunk(table: string, rows: unknown) {
  if (!isExportableTable(table)) return { table, inserted: 0, skipped: "table_retiree" };
  if (!Array.isArray(rows)) throw new Error("rows_must_be_array");
  if (rows.length === 0) return { table, inserted: 0 };
  if (rows.length > DB_MAX_CHUNK) throw new Error("chunk_too_large");
  const supabase = supabaseAdmin as any;
  let batch = rows as Record<string, unknown>[];
  const dropped: string[] = [];
  for (let attempt = 0; attempt < 40; attempt++) {
    const { error } = await supabase.from(table).insert(batch);
    if (!error) {
      return dropped.length
        ? { table, inserted: batch.length, dropped_columns: dropped }
        : { table, inserted: batch.length };
    }
    if (isMissingTableError(error)) return { table, inserted: 0, skipped: "table_retiree" };
    const column = missingColumnFromError(error);
    if (!column || dropped.includes(column)) return { table, inserted: 0, error: error.message };
    dropped.push(column);
    batch = batch.map((row) => {
      if (!row || typeof row !== "object") return row;
      const { [column]: _removed, ...rest } = row;
      return rest;
    });
  }
  return { table, inserted: 0, error: "too_many_unknown_columns" };
}

