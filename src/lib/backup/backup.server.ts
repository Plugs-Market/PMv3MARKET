/**
 * Sauvegardes de la boutique : réglages, historique et progression.
 *
 * Les sauvegardes sont centralisées sur le Google Drive de PMV3 KEY (pont signé) :
 * la boutique n'envoie plus rien elle-même vers Drive. Ce module conserve les
 * réglages, l'historique, la progression et l'arrêt d'une exécution.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

/**
 * Une exécution qui n'a plus donné signe de vie depuis ce délai est
 * considérée comme interrompue.
 */
const STALE_RUN_MS = 3 * 60 * 1000;

const MANAGED_BY_PANEL = {
  success: true,
  skipped: "managed_by_panel",
  managed_by_panel: true,
  message: "Sauvegardes gérées par PMV3 KEY : rien à lancer depuis la boutique.",
};

/** Coupe les sauvegardes locales de la boutique (réglages et historique conservés). */
export async function disableLocalBackupIfNoDrive(): Promise<boolean> {
  try {
    const db = supabaseAdmin as any;
    await db.from("backup_settings").update({ enabled: false }).eq("enabled", true);
    await db.rpc("backup_queue_unschedule");
    await db.rpc("exec_migration_sql", {
      p_sql: "DO $$ BEGIN IF to_regclass('cron.job') IS NOT NULL AND EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'app-backup-run') THEN PERFORM cron.unschedule('app-backup-run'); END IF; END $$",
    });
  } catch {
    /* non bloquant */
  }
  return true;
}

/** Dossiers de stockage disponibles + nombre de fichiers déjà sauvegardés. */
export async function listMediaBuckets() {
  const { data: buckets } = await (supabaseAdmin as any).storage.listBuckets();
  return (buckets || []).map((b: any) => ({ name: b.name || b.id, public: !!b.public }));
}

/** Réglages de sauvegarde : la ligne unique est créée si elle n'existe pas. */
export async function getOrCreateBackupSettings(): Promise<any> {
  const { data } = await (supabaseAdmin as any).from("backup_settings").select("*").limit(1).maybeSingle();
  if (data) return data;
  const { data: created, error } = await (supabaseAdmin as any)
    .from("backup_settings")
    .insert({
      enabled: false,
      frequency_hours: 24,
      retention_count: 7,
      drive_folder_name: "Backups PMv2",
      media_buckets: [],
    })
    .select("*")
    .single();
  if (error || !created) {
    // Course possible entre deux appels : on relit.
    const { data: again } = await (supabaseAdmin as any).from("backup_settings").select("*").limit(1).maybeSingle();
    if (again) return again;
    throw new Error(`Impossible de créer les réglages de sauvegarde : ${error?.message || "inconnu"}`);
  }
  return created;
}

/** Sauvegarde planifiée ou manuelle : gérée par PMV3 KEY. */
export async function runBackup(_trigger: "auto" | "manual" = "manual", _force = false) {
  await disableLocalBackupIfNoDrive();
  return MANAGED_BY_PANEL;
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<Record<string, any>> {
  const { data, error } = await (supabaseAdmin as any).rpc(fn, args);
  if (error) throw new Error(error.message);
  return (data ?? {}) as Record<string, any>;
}

/** Retire la planification d'appoint dès qu'il ne reste plus rien à traiter. */
async function releaseQueueTick(): Promise<void> {
  try {
    await rpc("backup_queue_unschedule", {});
  } catch {
    /* non bloquant */
  }
}

/** Ancienne file de sauvegarde locale : retire sa planification et ne fait plus rien. */
export async function processBackupQueue(_historyId?: string): Promise<Record<string, unknown>> {
  await releaseQueueTick();
  return MANAGED_BY_PANEL;
}

/** Demande l'arrêt propre du travail en cours. */
export async function cancelBackupRun(historyId: string) {
  const res = await rpc("backup_request_cancel", { _history_id: historyId });
  if (res["ok"] !== true) {
    return {
      success: false,
      code: "backup_not_active",
      error: "backup_not_active : aucune sauvegarde en cours ne correspond à cet identifiant.",
      history_id: historyId,
    };
  }
  if (res["status"] === "cancelled") await releaseQueueTick();
  return { success: true, history_id: historyId, status: res["status"] };
}

/** Progression en direct du travail courant (ou de la dernière exécution). */
export async function getBackupProgress(kind?: "db" | "media") {
  let query = (supabaseAdmin as any)
    .from("backup_history")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(1);
  if (kind) query = query.eq("kind", kind);
  const { data } = await query.maybeSingle();
  const row = (data ?? null) as Record<string, any> | null;

  if (!row) return { success: true, supported: true, running: false, entry: null };

  const started = row["started_at"] ? new Date(row["started_at"]).getTime() : 0;
  const elapsedMs = started ? Date.now() - started : 0;
  const percent = Math.max(0, Math.min(100, Math.trunc(Number(row["progress_percent"] || 0))));
  const status = String(row["status"] || "");

  return {
    success: true,
    supported: true,
    running: status === "running" || status === "queued",
    history_id: row["id"],
    kind: row["kind"] || "db",
    status,
    phase: row["phase"] ?? null,
    percent,
    cancel_requested: Boolean(row["cancel_requested"]),
    started_by: row["started_by"] ?? null,
    eta_seconds: percent > 0 && percent < 100 ? Math.max(0, Math.round(((elapsedMs / percent) * (100 - percent)) / 1000)) : null,
    elapsed_seconds: Math.round(elapsedMs / 1000),
    tables_done: Number(row["tables_done"] || 0),
    tables_total: Number(row["tables_total"] || 0),
    rows_done: Number(row["rows_done"] || 0),
    media_done: Number(row["media_done"] || 0),
    media_total: Number(row["media_total"] || 0),
    media_uploaded: Number(row["media_uploaded"] || 0),
    media_pending: Number(row["media_pending"] || 0),
    entry: row,
  };
}

/** Clôture les exécutions restées « en cours » sans nouvelle depuis longtemps. */
async function closeStaleRuns() {
  const staleBefore = new Date(Date.now() - STALE_RUN_MS).toISOString();
  await (supabaseAdmin as any).from("backup_history").update({
    status: "error",
    finished_at: new Date().toISOString(),
    error: "Exécution interrompue avant sa finalisation",
    phase: "Interrompue",
    updated_at: new Date().toISOString(),
  }).eq("status", "running").lt("updated_at", staleBefore);
}

/**
 * Tables et colonnes attendues par les sauvegardes 4.89.0.
 * Sert de repli quand la fonction de diagnostic n'existe pas encore.
 */
const BACKUP_SCHEMA_REQUIREMENTS: Record<string, string[]> = {
  backup_settings: [
    "id", "enabled", "frequency_hours", "retention_count", "drive_folder_name", "drive_folder_id",
    "media_buckets", "last_run_at", "last_media_run_at", "created_at", "updated_at",
  ],
  backup_history: [
    "id", "kind", "trigger", "status", "phase", "file_name", "drive_file_id", "size_bytes",
    "tables_count", "rows_count", "tables_done", "tables_total", "rows_done", "media_done",
    "media_total", "media_uploaded", "media_pending", "cursor", "summary", "error", "started_by",
    "cancel_requested", "created_at", "updated_at", "finished_at",
  ],
  backup_media_index: ["id", "bucket", "path", "size", "drive_file_id", "uploaded_at"],
  backup_jobs: [
    "id", "history_id", "kind", "status", "lease_token", "lease_expires_at", "attempts",
    "next_run_at", "cancel_requested", "last_error", "created_at", "updated_at",
  ],
};

/**
 * Auto-diagnostic : liste les tables/colonnes manquantes. Aucune écriture.
 * Lit `information_schema` via la fonction SQL dédiée ; sur une base qui n'a
 * même pas cette fonction, on sonde table par table sans jamais planter.
 */
export async function checkBackupSchema(): Promise<{ ok: boolean; missing: string[] }> {
  try {
    const { data, error } = await (supabaseAdmin as any).rpc("backup_schema_report", {});
    if (!error && data && typeof data === "object") {
      const missing = Array.isArray((data as any).missing) ? ((data as any).missing as string[]) : [];
      return { ok: missing.length === 0, missing };
    }
  } catch {
    /* repli ci-dessous */
  }

  const missing: string[] = [];
  for (const [table, columns] of Object.entries(BACKUP_SCHEMA_REQUIREMENTS)) {
    const { error: tableError } = await (supabaseAdmin as any).from(table).select("*").limit(1);
    if (tableError) {
      missing.push(table);
      continue;
    }
    for (const column of columns) {
      const { error } = await (supabaseAdmin as any).from(table).select(column).limit(1);
      if (error) missing.push(`${table}.${column}`);
    }
  }
  return { ok: missing.length === 0, missing: [...new Set(missing)] };
}

/** Traduit une erreur PostgREST de colonne/table absente en code stable `schema_outdated`. */
function schemaOutdatedFrom(message: string): { success: false; code: string; error: string } | null {
  const m = message || "";
  const col = /Could not find the '([^']+)' column of '([^']+)'/i.exec(m);
  if (col) {
    return {
      success: false,
      code: "schema_outdated",
      error: `schema_outdated : la base de cette boutique n'a pas le champ « ${col[2]}.${col[1]} ». Applique la mise à jour de la base (kit 4.88.0), puis réessaie.`,
    };
  }
  const rel = /relation "?(?:public\.)?(backup_[a-z_]+)"? does not exist/i.exec(m);
  if (rel) {
    return {
      success: false,
      code: "schema_outdated",
      error: `schema_outdated : la table « ${rel[1]} » est absente de la base de cette boutique. Applique la mise à jour de la base (kit 4.88.0), puis réessaie.`,
    };
  }
  if (/schema cache/i.test(m) && /backup_/i.test(m)) {
    return {
      success: false,
      code: "schema_outdated",
      error: `schema_outdated : la base de cette boutique n'est pas à jour pour les sauvegardes. Applique la mise à jour de la base (kit 4.88.0), puis réessaie. Détail : ${m}`,
    };
  }
  return null;
}

/** Routeur admin (équivalent `admin-backup`). */
export async function handleBackupAction(body: Record<string, any>) {
  try {
    await requireAdmin(body?.token);
  } catch {
    return { success: false, error: "Non autorisé" };
  }
  return runBackupAction(body);
}

/**
 * Même routeur, sans authentification : réservé aux appelants déjà vérifiés (pont signé).
 * Les erreurs de schéma obsolète sont traduites en `schema_outdated`.
 */
export async function runBackupAction(body: Record<string, any>) {
  try {
    const res = (await runBackupActionInner(body)) as Record<string, any>;
    if (res && res.success === false && typeof res.error === "string") {
      const mapped = schemaOutdatedFrom(res.error);
      if (mapped) return mapped;
    }
    return res;
  } catch (e: any) {
    const mapped = schemaOutdatedFrom(e?.message || String(e));
    if (mapped) return mapped;
    throw e;
  }
}

async function runBackupActionInner(body: Record<string, any>) {
  const action = body?.action;

  // Auto-diagnostic du schéma (aucune écriture).
  if (action === "schema-check") {
    const { ok, missing } = await checkBackupSchema();
    return { success: true, ok, missing };
  }





  if (action === "get") {
    await closeStaleRuns();
    const s = await getOrCreateBackupSettings();
    const { data: h } = await (supabaseAdmin as any)
      .from("backup_history").select("*").order("started_at", { ascending: false }).limit(50);
    return { success: true, settings: s, history: h || [] };
  }

  if (action === "update") {
    const settings = body?.settings || {};
    const patch: Record<string, any> = {};

    if (settings.enabled !== undefined) {
      if (typeof settings.enabled !== "boolean") return { success: false, error: "enabled doit être vrai ou faux" };
      patch.enabled = settings.enabled;
    }
    if (settings.frequency_hours !== undefined) {
      const v = Math.trunc(Number(settings.frequency_hours));
      if (!Number.isFinite(v) || v < 1 || v > 720) {
        return { success: false, error: "frequency_hours doit être un nombre d'heures entre 1 et 720" };
      }
      patch.frequency_hours = v;
    }
    if (settings.retention_count !== undefined) {
      const v = Math.trunc(Number(settings.retention_count));
      if (!Number.isFinite(v) || v < 1 || v > 365) {
        return { success: false, error: "retention_count doit être un nombre entre 1 et 365" };
      }
      patch.retention_count = v;
    }
    if (settings.drive_folder_name !== undefined) {
      const name = typeof settings.drive_folder_name === "string" ? settings.drive_folder_name.trim() : "";
      patch.drive_folder_name = (name || "Backups PMv2").slice(0, 200);
    }
    if (settings.media_buckets !== undefined) {
      if (!Array.isArray(settings.media_buckets)) {
        return { success: false, error: "media_buckets doit être une liste de noms de dossiers" };
      }
      patch.media_buckets = settings.media_buckets
        .filter((b: unknown) => typeof b === "string" && b.trim())
        .map((b: string) => b.trim().slice(0, 120))
        .slice(0, 100);
    }

    // UPSERT : la ligne de réglages est créée si la boutique n'en a pas encore.
    const current = await getOrCreateBackupSettings();
    if (Object.keys(patch).length) {
      const { error } = await (supabaseAdmin as any)
        .from("backup_settings").update(patch).eq("id", current.id);
      if (error) return { success: false, error: `Enregistrement refusé : ${error.message}` };
    }

    const { data: saved } = await (supabaseAdmin as any)
      .from("backup_settings").select("*").eq("id", current.id).maybeSingle();
    if (!saved) return { success: false, error: "Réglages introuvables après enregistrement" };

    // Vérification stricte : aucun champ reçu ne doit être ignoré en silence.
    for (const [k, v] of Object.entries(patch)) {
      const got = (saved as any)[k];
      const same = Array.isArray(v)
        ? JSON.stringify([...(got || [])].sort()) === JSON.stringify([...v].sort())
        : got === v;
      if (!same) return { success: false, error: `Le champ ${k} n'a pas pu être enregistré`, settings: saved };
    }

    // Auto-déploiement de la tâche planifiée (créée/recréée après un remix).
    try {
      const { ensureCronJobs } = await import("@/lib/cron/cron.server");
      await ensureCronJobs();
    } catch {
      /* non bloquant : la sauvegarde manuelle reste disponible */
    }
    return { success: true, settings: saved };
  }

  // Démarrages et restauration : gérés par PMV3 KEY.
  if (["run-now", "run-media-now", "run-continue", "run-media-continue", "restore-media"].includes(action)) {
    await disableLocalBackupIfNoDrive();
    return MANAGED_BY_PANEL;
  }

  // Arrêt propre du travail en cours.
  if (action === "cancel") {
    const historyId = typeof body?.historyId === "string" ? body.historyId : "";
    if (!historyId) return { success: false, error: "historyId required" };
    return await cancelBackupRun(historyId);
  }

  // Progression en direct.
  if (action === "progress") {
    const k = body?.kind === "media" ? "media" : body?.kind === "db" ? "db" : undefined;
    return await getBackupProgress(k);
  }


  if (action === "media-buckets") {
    const buckets = await listMediaBuckets();
    return { success: true, buckets };
  }

  if (action === "delete-history") {
    if (!body?.historyId) return { success: false, error: "historyId required" };
    await (supabaseAdmin as any).from("backup_history").delete().eq("id", body.historyId);
    return { success: true };
  }

  return { success: false, error: "Action inconnue" };
}
