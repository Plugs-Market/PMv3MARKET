/**
 * Moteur de migrations embarqué.
 *
 * Les fichiers `supabase/migrations/*.sql` sont inclus dans le build serveur.
 * Au démarrage (ou via le panel admin), l'app compare cette liste au contenu de
 * la table `schema_migrations` et exécute, dans l'ordre chronologique, celles
 * qui n'ont jamais été jouées.
 *
 * Aucune entrée HTTP n'est jamais exécutée : seul le contenu embarqué peut
 * arriver jusqu'à `exec_migration_sql`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type MigrationState = "applied" | "baseline" | "pending" | "failed" | "running" | "diverged";

export interface MigrationEntry {
  filename: string;
  checksum: string;
  state: MigrationState;
  appliedAt?: string | null;
  error?: string | null;
  durationMs?: number | null;
}

export interface MigrationStatus {
  installed: boolean;
  total: number;
  applied: number;
  pending: number;
  failed: number;
  diverged: number;
  entries: MigrationEntry[];
}

const rawFiles = import.meta.glob("/supabase/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

let cachedFiles: { filename: string; sql: string; checksum: string }[] | null = null;

async function sha256(text: string) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Liste triée des migrations embarquées dans ce build (avec empreinte). */
export async function loadBundledMigrations() {
  if (cachedFiles) return cachedFiles;
  const entries = await Promise.all(
    Object.entries(rawFiles).map(async ([path, sql]) => ({
      filename: path.split("/").pop() as string,
      sql,
      checksum: await sha256(sql),
    })),
  );
  entries.sort((a, b) => a.filename.localeCompare(b.filename));
  cachedFiles = entries;
  return entries;
}

function isMissingTable(error: { code?: string | null; message?: string | null } | null) {
  if (!error) return false;
  const code = String(error.code || "");
  const message = String(error.message || "").toLowerCase();
  return code === "42P01" || message.includes("schema_migrations") && message.includes("does not exist");
}

type RecordedRow = {
  filename: string;
  checksum: string;
  status: string;
  error: string | null;
  duration_ms: number | null;
  applied_at: string | null;
};

async function fetchRecorded(): Promise<{ installed: boolean; rows: RecordedRow[] }> {
  const { data, error } = await supabaseAdmin
    .from("schema_migrations" as never)
    .select("filename, checksum, status, error, duration_ms, applied_at");
  if (error) {
    if (isMissingTable(error)) return { installed: false, rows: [] };
    throw new Error(error.message);
  }
  return { installed: true, rows: (data ?? []) as unknown as RecordedRow[] };
}

/** État complet : ce qui est appliqué, en attente, en échec ou divergent. */
export async function getMigrationStatus(): Promise<MigrationStatus> {
  const bundled = await loadBundledMigrations();
  const { installed, rows } = await fetchRecorded();
  const byName = new Map(rows.map((r) => [r.filename, r]));

  const entries: MigrationEntry[] = bundled.map((file) => {
    const row = byName.get(file.filename);
    if (!row) {
      return { filename: file.filename, checksum: file.checksum, state: "pending" as const };
    }
    let state: MigrationState;
    if (row.status === "failed") state = "failed";
    else if (row.status === "running") state = "running";
    else if (row.status === "baseline") state = "baseline";
    else if (row.checksum !== file.checksum) state = "diverged";
    else state = "applied";
    return {
      filename: file.filename,
      checksum: file.checksum,
      state,
      appliedAt: row.applied_at,
      error: row.error,
      durationMs: row.duration_ms,
    };
  });

  return {
    installed,
    total: entries.length,
    applied: entries.filter((e) => e.state === "applied" || e.state === "baseline").length,
    pending: entries.filter((e) => e.state === "pending").length,
    failed: entries.filter((e) => e.state === "failed").length,
    diverged: entries.filter((e) => e.state === "diverged").length,
    entries,
  };
}

async function audit(action: string, target: string, actor: string) {
  try {
    await supabaseAdmin.from("mcp_audit_log").insert({
      actor_email: actor,
      action,
      target: target.slice(0, 500),
    } as never);
  } catch {
    /* audit best-effort */
  }
}

export interface RunResult {
  installed: boolean;
  executed: string[];
  skipped: number;
  failed?: { filename: string; error: string } | null;
}

/**
 * Exécute les migrations manquantes, dans l'ordre, une par une.
 * En cas d'échec : arrêt immédiat, l'erreur est mémorisée, aucune relance en boucle.
 */
export async function runPendingMigrations(actor = "system", auto = false): Promise<RunResult> {
  const bundled = await loadBundledMigrations();
  const { installed, rows } = await fetchRecorded();
  if (!installed) return { installed: false, executed: [], skipped: 0, failed: null };

  // Sécurité : sur un suivi vide (moteur tout juste installé), l'exécution
  // automatique ne rejoue JAMAIS l'historique complet. L'admin choisit d'abord
  // la ligne de base depuis le panel.
  if (auto && rows.length === 0) {
    return { installed: true, executed: [], skipped: bundled.length, failed: null };
  }



  const byName = new Map(rows.map((r) => [r.filename, r]));
  const executed: string[] = [];
  let skipped = 0;

  for (const file of bundled) {
    const row = byName.get(file.filename);
    if (row) {
      // Déjà connue : jamais rejouée (y compris si le contenu a changé côté source).
      skipped += 1;
      if (row.status === "failed") {
        return {
          installed: true,
          executed,
          skipped,
          failed: { filename: file.filename, error: row.error || "Échec précédent non résolu" },
        };
      }
      continue;
    }

    // Verrou : l'unicité de `filename` empêche deux exécutions concurrentes.
    const { error: lockError } = await supabaseAdmin.from("schema_migrations" as never).insert({
      filename: file.filename,
      checksum: file.checksum,
      status: "running",
    } as never);
    if (lockError) {
      // Une autre instance vient de prendre la main : on s'arrête proprement.
      return { installed: true, executed, skipped, failed: null };
    }

    const startedAt = Date.now();
    const { error } = await supabaseAdmin.rpc("exec_migration_sql" as never, {
      p_sql: file.sql,
    } as never);
    const duration = Date.now() - startedAt;

    if (error) {
      await supabaseAdmin
        .from("schema_migrations" as never)
        .update({ status: "failed", error: error.message.slice(0, 4000), duration_ms: duration } as never)
        .eq("filename", file.filename);
      await audit("migration_failed", `${file.filename}: ${error.message}`, actor);
      return { installed: true, executed, skipped, failed: { filename: file.filename, error: error.message } };
    }

    await supabaseAdmin
      .from("schema_migrations" as never)
      .update({ status: "applied", error: null, duration_ms: duration } as never)
      .eq("filename", file.filename);
    executed.push(file.filename);
    await audit("migration_applied", `${file.filename} (${duration}ms)`, actor);
  }

  return { installed: true, executed, skipped, failed: null };
}

/**
 * Ligne de base : marque toutes les migrations embarquées comme déjà appliquées,
 * sans rien exécuter. À utiliser une seule fois sur un projet existant dont le
 * schéma est déjà à jour.
 */
export async function baselineMigrations(actor = "admin") {
  const bundled = await loadBundledMigrations();
  const { installed, rows } = await fetchRecorded();
  if (!installed) return { installed: false, marked: 0 };

  const known = new Set(rows.map((r) => r.filename));
  const toInsert = bundled
    .filter((f) => !known.has(f.filename))
    .map((f) => ({ filename: f.filename, checksum: f.checksum, status: "baseline" }));

  if (toInsert.length > 0) {
    const { error } = await supabaseAdmin.from("schema_migrations" as never).insert(toInsert as never);
    if (error) throw new Error(error.message);
  }
  await audit("migrations_baseline", `${toInsert.length} fichiers`, actor);
  return { installed: true, marked: toInsert.length };
}

/** Marque manuellement une migration comme appliquée (ou relance un échec). */
export async function setMigrationState(
  filename: string,
  action: "mark_applied" | "retry",
  actor = "admin",
) {
  const bundled = await loadBundledMigrations();
  const file = bundled.find((f) => f.filename === filename);
  if (!file) throw new Error("Migration introuvable dans ce build");

  if (action === "mark_applied") {
    const { error } = await supabaseAdmin.from("schema_migrations" as never).upsert(
      { filename: file.filename, checksum: file.checksum, status: "baseline", error: null } as never,
      { onConflict: "filename" },
    );
    if (error) throw new Error(error.message);
    await audit("migration_marked_applied", file.filename, actor);
    return { success: true as const };
  }

  const { error: delError } = await supabaseAdmin
    .from("schema_migrations" as never)
    .delete()
    .eq("filename", file.filename);
  if (delError) throw new Error(delError.message);
  await audit("migration_retry", file.filename, actor);
  return { success: true as const };
}

let autoRunPromise: Promise<unknown> | null = null;

/**
 * Déclenchement automatique au premier rendu serveur après un déploiement.
 * Ne s'exécute qu'une fois par instance et n'interrompt jamais le rendu.
 */
export function ensureMigrationsAppliedOnce() {
  if (autoRunPromise) return autoRunPromise;
  autoRunPromise = runPendingMigrations("auto-deploy", true)
    .then((result) => {
      if (result.executed.length > 0) {
        console.log(`[migrations] ${result.executed.length} migration(s) appliquée(s)`);
      }
      if (result.failed) {
        console.error(`[migrations] échec sur ${result.failed.filename}: ${result.failed.error}`);
      }
      return result;
    })
    .catch((e) => {
      console.error("[migrations] exécution automatique impossible:", (e as Error)?.message);
      return null;
    });
  return autoRunPromise;
}
