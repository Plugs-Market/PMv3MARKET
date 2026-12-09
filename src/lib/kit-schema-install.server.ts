/**
 * Server-only. 4.99.4 — Installation autonome du schéma du kit d'intégration.
 *
 * Problème résolu : la diffusion GitHub n'applique le SQL que si la boutique a
 * renseigné SUPABASE_DB_URL. La plupart ne l'ont pas : le code du kit arrivait
 * sans ses tables (PGRST205 côté panel). Chaque boutique embarque désormais le
 * SQL du kit dans son bundle serveur et l'applique elle-même via la fonction
 * SECURITY DEFINER public.exec_migration_sql (EXECUTE réservé à service_role).
 *
 * Registre partagé : public.schema_migrations (filename = "kit_<fichier>").
 * Les fichiers du kit sont idempotents, donc un double passage est sans effet.
 * 0011 fait partie de l'inventaire installable : le panel ne peut plus l'attendre
 * indéfiniment alors que l'installateur l'exclut de sa propre file de reprise.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import kitManifest from "./kit-schema-manifest.json";

/** SQL du kit embarqué au build (aucune lecture disque dans le Worker). */
const KIT_SQL = import.meta.glob("/drizzle/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const REGISTRY_PREFIX = "kit_";

/**
 * 4.99.4 — inventaire canonique. Seuls ces fichiers participent au total et
 * peuvent être exécutés par le pont. Les anciens SQL restés dans un remix sont
 * conservés mais ignorés. 0005 amorce l'exécuteur par le canal privilégié ;
 * 0011 consolide le socle après son amorçage privilégié ; 0007 vise le stockage
 * géré et n'est donc jamais auto-exécuté.
 */
const CANONICAL_KIT_FILES = kitManifest.installable;
const KIT_BUNDLE_VERSION = kitManifest.kit_version;
const LOCK_LEASE_SECONDS = 180;
const GLOBAL_LOCK_KEY = "kit_schema_install";
const LOCK_BOOTSTRAP_FILE = "0009_kit_schema_durable_lock_4944.sql";

export type KitSchemaFile = {
  file: string;
  key: string;
  status: "applied" | "pending" | "running" | "failed";
  error?: string;
  notice?: string;
  /** Fichier inscrit par l'installateur VPS (_pmv2_shop_migrations), pas encore au registre du kit. */
  via_installer?: boolean;
  /** Contenu du fichier différent de celui qui a été appliqué (information). */
  changed?: boolean;
};

export type KitSchemaProgress = {
  total: number;
  completed: number;
  failed: number;
  remaining: number;
  percent: number;
  current_file: string | null;
  started_at: string | null;
  updated_at: string;
};

export type KitSchemaStatus = {
  success: boolean;
  state: "ok" | "pending" | "unavailable" | "error";
  bootstrap: {
    available: boolean;
    registry_available: boolean;
    executor_available: boolean;
    lock_available: boolean;
    message: string;
  };
  bundle: { version: string; total: number; files: string[] };
  files: KitSchemaFile[];
  applied: string[];
  missing: string[];
  last_applied_at: string | null;
  /** Fichiers appliqués dont le contenu a changé depuis (information, jamais rejoués). */
  changed: string[];
  progress: KitSchemaProgress;
  message: string;
};

export type EnsureKitSchemaOptions = {
  force?: boolean;
  missingOnly?: boolean;
  maxFiles?: number;
};

function kitFiles() {
  const byName = new Map(
    Object.keys(KIT_SQL).map((path) => [path.split("/").pop() as string, path]),
  );
  return CANONICAL_KIT_FILES.flatMap((file) => {
    const path = byName.get(file);
    return path ? [{ path, file }] : [];
  });
}

function bundleInfo() {
  return { version: KIT_BUNDLE_VERSION, total: CANONICAL_KIT_FILES.length, files: [...CANONICAL_KIT_FILES] };
}

/** Registre de l'installateur VPS : chemins « drizzle/migrations/<fichier> » déjà exécutés. */
const INSTALLER_PREFIX = "drizzle/migrations/";

async function readInstallerRegistry(): Promise<Set<string>> {
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("_pmv2_shop_migrations")
    .select("name")
    .in("name", CANONICAL_KIT_FILES.map((file) => INSTALLER_PREFIX + file));
  if (error) return new Set();
  return new Set(((data ?? []) as { name: string }[]).map((row) => row.name.slice(INSTALLER_PREFIX.length)));
}

let bundleChecksums: Map<string, string> | null = null;

/** Empreinte SHA-256 de chaque fichier embarqué (même calcul que sha256sum côté installateur). */
async function bundleChecksum(): Promise<Map<string, string>> {
  if (bundleChecksums) return bundleChecksums;
  const map = new Map<string, string>();
  for (const { path, file } of kitFiles()) map.set(file, await sha256(KIT_SQL[path] ?? ""));
  bundleChecksums = map;
  return map;
}

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Découpe un fichier SQL en instructions, en respectant les chaînes, les
 * commentaires et les blocs $$ … $$ / $tag$ … $tag$ (fonctions, DO).
 */
export function splitSqlStatements(sql: string): string[] {
  const out: string[] = [];
  let buf = "";
  let i = 0;
  let quote: "'" | '"' | null = null;
  let tag: string | null = null;

  while (i < sql.length) {
    const c = sql[i] as string;
    const rest = sql.slice(i);
    if (tag) {
      if (rest.startsWith(tag)) {
        buf += tag;
        i += tag.length;
        tag = null;
        continue;
      }
      buf += c;
      i++;
      continue;
    }
    if (quote) {
      buf += c;
      i++;
      if (c === quote) {
        if (sql[i] === quote) {
          buf += quote;
          i++;
        } else quote = null;
      }
      continue;
    }
    if (c === "-" && sql[i + 1] === "-") {
      const nl = sql.indexOf("\n", i);
      const stop = nl === -1 ? sql.length : nl;
      buf += sql.slice(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      const endComment = sql.indexOf("*/", i + 2);
      const stop = endComment === -1 ? sql.length : endComment + 2;
      buf += sql.slice(i, stop);
      i = stop;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c as "'" | '"';
      buf += c;
      i++;
      continue;
    }
    if (c === "$") {
      const match = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(rest);
      if (match) {
        tag = match[0];
        buf += tag;
        i += tag.length;
        continue;
      }
    }
    if (c === ";") {
      const statement = buf.trim();
      if (statement) out.push(statement);
      buf = "";
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  const last = buf.trim();
  if (last) out.push(last);
  return out.filter((statement) => statement.replace(/--[^\n]*/g, "").trim().length > 0);
}

/**
 * Codes « l'objet existe déjà » : les anciens fichiers du kit ne sont pas tous
 * écrits en IF NOT EXISTS. Sur une boutique déjà installée, ces erreurs sont
 * normales et ne doivent pas faire échouer le rattrapage.
 */
const BENIGN_CODES = new Set(["42710", "42P07", "42P06", "42701", "42723", "42P16", "23505"]);

function isBenign(code: string, message: string) {
  if (BENIGN_CODES.has(code)) return true;
  const m = message.toLowerCase();
  return m.includes("already exists") || m.includes("existe déjà");
}

/**
 * 4.93.2 — Schémas gérés (storage.*, etc.) : ces tables appartiennent au
 * service système, jamais à la boutique. L'exécuteur du kit ne doit JAMAIS
 * tenter d'en modifier les policies, la structure, les droits ou le
 * propriétaire (sinon SQLSTATE 42501 « must be owner of relation objects »).
 * Ces instructions sont écartées avant exécution et signalées comme action
 * manuelle distincte ; le reste du fichier s'applique normalement.
 */
const MANAGED_SCHEMA_RE = /\b(storage|auth|realtime|supabase_functions|vault)\s*\.\s*\w+/i;
const MANAGED_DDL_RE = /\b(policy|grant|revoke|alter|owner|trigger|rls|row level security)\b/i;

function targetsManagedSchema(statement: string): boolean {
  return MANAGED_SCHEMA_RE.test(statement) && MANAGED_DDL_RE.test(statement);
}

/** 4.93.2 — Traduction spécifique du 42501 sur une table système protégée. */
function translateSystemTableError(code: string, message: string): string | null {
  if (code !== "42501") return null;
  if (!/\b(objects|buckets)\b/i.test(message)) return null;
  return (
    "Table système protégée (storage) : la boutique ne peut pas modifier " +
    "« objects » (SQLSTATE 42501). Ce n'est pas une indisponibilité de la " +
    "boutique — cette adaptation du stockage relève d'une action manuelle " +
    "distincte signalée au panel."
  );
}

async function bootstrapStatus() {
  const db = supabaseAdmin as any;
  const [{ error: registryError }, { error: locksError }, { error: executorError }] = await Promise.all([
    db.from("schema_migrations").select("filename, status").limit(1),
    db.from("kit_schema_locks").select("filename").limit(1),
    // Contrôle de disponibilité en lecture seule : n'installe et ne modifie rien.
    db.rpc("exec_migration_sql", { p_sql: "SELECT 1" }),
  ]);
  const registryAvailable = !registryError;
  const lockAvailable = !locksError;
  const executorAvailable = !executorError;
  // 4.94.6 — le verrou 0009 n'est plus un prérequis manuel. Dès que le
  // registre et l'exécuteur 0005 existent, l'installateur peut créer le verrou
  // lui-même puis poursuivre les fichiers canoniques.
  const available = registryAvailable && executorAvailable;
  const missing = [
    !registryAvailable ? "registre public.schema_migrations" : "",
    !executorAvailable ? "fonction public.exec_migration_sql" : "",
    !lockAvailable && !available ? "verrou durable 4.94.4" : "",
  ].filter(Boolean);
  return {
    available,
    registry_available: registryAvailable,
    executor_available: executorAvailable,
    lock_available: lockAvailable,
    message: available
      ? lockAvailable
        ? "Socle d'installation durable disponible."
        : "Le verrou durable va être installé automatiquement avant la reprise du schéma."
      : `Amorçage SQL initial requis : ${missing.join(" et ")}.`,
  };
}

async function readRegistry() {
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("schema_migrations")
    .select("filename, status, error, applied_at, checksum")
    .in("filename", CANONICAL_KIT_FILES.map((file) => REGISTRY_PREFIX + file));
  if (error) return { rows: [] as any[], error: String(error.message ?? error) };
  return { rows: (data ?? []) as any[], error: null as string | null };
}

async function readLocks() {
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("kit_schema_locks")
    .select("filename, started_at, updated_at, lock_expires_at")
    .eq("filename", GLOBAL_LOCK_KEY)
    .gt("lock_expires_at", new Date().toISOString());
  if (error) return [] as any[];
  return (data ?? []) as any[];
}

async function recordFile(key: string, checksum: string, status: string, durationMs: number, errorMessage?: string) {
  const db = supabaseAdmin as any;
  const row = {
    filename: key,
    checksum,
    status,
    error: errorMessage ?? null,
    duration_ms: Math.max(0, Math.round(durationMs)),
    applied_at: new Date().toISOString(),
  };
  const { error } = await db.from("schema_migrations").upsert(row, { onConflict: "filename" });
  if (error) {
    await db.from("schema_migrations").delete().eq("filename", key);
    await db.from("schema_migrations").insert(row);
  }
}

async function claimFile(key: string, ownerToken: string) {
  const db = supabaseAdmin as any;
  const { data, error } = await db.rpc("kit_claim_schema_file", {
    p_filename: key,
    p_owner_token: ownerToken,
    p_lease_seconds: LOCK_LEASE_SECONDS,
  });
  return !error && data === true;
}

async function releaseFile(key: string, ownerToken: string) {
  const db = supabaseAdmin as any;
  await db.rpc("kit_release_schema_file", { p_filename: key, p_owner_token: ownerToken });
}

function makeProgress(files: KitSchemaFile[], locks: any[]): KitSchemaProgress {
  const completed = files.filter((file) => file.status === "applied").length;
  const failed = files.filter((file) => file.status === "failed").length;
  const current = locks[0] as any;
  return {
    total: CANONICAL_KIT_FILES.length,
    completed,
    failed,
    remaining: CANONICAL_KIT_FILES.length - completed,
    percent: CANONICAL_KIT_FILES.length === 0 ? 100 : Math.round((completed / CANONICAL_KIT_FILES.length) * 100),
    current_file: files.find((file) => file.status === "running")?.file ?? null,
    started_at: current?.started_at ? String(current.started_at) : null,
    updated_at: current?.updated_at ? String(current.updated_at) : new Date().toISOString(),
  };
}

async function readStatus(): Promise<KitSchemaStatus> {
  const files = kitFiles();
  const availableFiles = new Set(files.map(({ file }) => file));
  const [bootstrap, registry, locks, installed, checksums] = await Promise.all([
    bootstrapStatus(), readRegistry(), readLocks(), readInstallerRegistry(), bundleChecksum(),
  ]);
  const done = new Map<string, any>();
  for (const row of registry.rows) done.set(String(row.filename), row);

  let lastApplied: string | null = null;
  const result: KitSchemaFile[] = CANONICAL_KIT_FILES.map((file) => {
    const key = REGISTRY_PREFIX + file;
    const known = done.get(key);
    if (!availableFiles.has(file)) return { file, key, status: "pending", error: "Fichier canonique absent du bundle publié." };
    if (known?.status === "applied") {
      if (known.applied_at && (!lastApplied || known.applied_at > lastApplied)) lastApplied = known.applied_at;
      const changed = !!known.checksum && !!checksums.get(file) && known.checksum !== checksums.get(file);
      return changed ? { file, key, status: "applied", changed } : { file, key, status: "applied" };
    }
    // Déjà exécuté (en une transaction) par l'installateur VPS : jamais rejoué.
    if (installed.has(file)) return { file, key, status: "applied", via_installer: true };
    if (known?.status === "running" && locks.length > 0) return { file, key, status: "running" };
    if (known?.status === "running") return { file, key, status: "pending" };
    if (known?.status === "failed") return { file, key, status: "failed", error: String(known.error ?? "") };
    return { file, key, status: "pending", error: bootstrap.available ? undefined : bootstrap.message };
  });

  const missing = result.filter((file) => file.status !== "applied").map((file) => file.file);
  const progress = makeProgress(result, locks);
  const state: KitSchemaStatus["state"] = !bootstrap.available
    ? "unavailable"
    : result.some((file) => file.status === "failed")
      ? "error"
      : missing.length > 0
        ? "pending"
        : "ok";
  const message = state === "ok"
    ? "Schéma du kit installé."
    : state === "unavailable"
      ? bootstrap.message
      : state === "error"
        ? `Une partie du schéma du kit n'a pas pu être appliquée : ${missing.join(", ")}.`
        : progress.current_file
          ? `Installation du schéma du kit en cours : ${progress.completed}/${progress.total} fichier(s) appliqué(s).`
          : `Schéma du kit incomplet : ${missing.join(", ")}.`;

  return {
    success: state === "ok",
    state,
    bootstrap,
    bundle: bundleInfo(),
    files: result,
    applied: result.filter((file) => file.status === "applied").map((file) => file.file),
    missing,
    last_applied_at: lastApplied,
    changed: result.filter((file) => file.changed).map((file) => file.file),
    progress,
    message,
  };
}

/**
 * Inscrit au registre du kit les fichiers déjà exécutés par l'installateur VPS,
 * avec l'empreinte du fichier embarqué : les deux registres restent alignés.
 */
async function adoptInstallerFiles(status: KitSchemaStatus): Promise<number> {
  const adopt = status.files.filter((file) => file.via_installer);
  if (adopt.length === 0) return 0;
  const checksums = await bundleChecksum();
  for (const file of adopt) await recordFile(file.key, checksums.get(file.file) ?? "", "applied", 0);
  return adopt.length;
}

async function applyOne(path: string, file: string) {
  const db = supabaseAdmin as any;
  const key = REGISTRY_PREFIX + file;
  const registry = await readRegistry();
  if (registry.rows.some((row) => row.filename === key && row.status === "applied")) return false;
  const sql = KIT_SQL[path] ?? "";
  const checksum = await sha256(sql);
  const started = Date.now();
  await recordFile(key, checksum, "running", 0);
  let failure: string | null = null;
  const statements = splitSqlStatements(sql).filter((statement) => !targetsManagedSchema(statement));
  // Fichier entier en un seul appel : une seule transaction, tout ou rien.
  // En cas d'erreur (objet déjà présent sur une ancienne boutique…), rien n'a
  // été écrit et l'on rejoue instruction par instruction avec la tolérance.
  const whole = statements.length > 1
    ? await db.rpc("exec_migration_sql", { p_sql: statements.join(";\n") })
    : { error: { code: "single" } };
  if (!whole.error) {
    await recordFile(key, checksum, "applied", Date.now() - started);
    return true;
  }
  for (const statement of statements) {
    if (targetsManagedSchema(statement)) continue;
    const { error } = await db.rpc("exec_migration_sql", { p_sql: statement });
    if (!error) continue;
    const code = String(error.code ?? "");
    const message = String(error.message ?? "");
    if (isBenign(code, message)) continue;
    // 4.110.1 — table facultative absente du remix : étape ignorée, jamais une
    // erreur. Le rattrapage (kit-schema-audit) crée ensuite la table complète.
    if (code === "42P01") continue;
    failure = translateSystemTableError(code, message) ?? `${code} ${message}`.trim();
    break;
  }
  const duration = Date.now() - started;
  if (failure) {
    await recordFile(key, checksum, "failed", duration, failure);
    console.error(`[kit schéma] ${file} non appliqué : ${failure}`);
  } else {
    await recordFile(key, checksum, "applied", duration);
  }
  return true;
}

/**
 * 4.94.6 — résout le paradoxe de bootstrap 0009 : l'ancien installateur
 * exigeait le verrou avant de pouvoir installer le fichier qui crée ce verrou.
 * 0009 est idempotent ; les créations concurrentes sont donc sans effet de
 * bord et le verrou durable prend le relais immédiatement après.
 */
async function ensureDurableLock(): Promise<boolean> {
  const bootstrap = await bootstrapStatus();
  if (bootstrap.lock_available) return true;
  if (!bootstrap.registry_available || !bootstrap.executor_available) return false;
  const entry = kitFilesFromNames([LOCK_BOOTSTRAP_FILE])[0];
  if (!entry) {
    console.error("[kit schéma] fichier d'amorçage du verrou absent du bundle");
    return false;
  }
  await applyOne(entry.path, entry.file);
  return (await bootstrapStatus()).lock_available;
}

function kitFilesFromNames(names: readonly string[]) {
  const byName = new Map(
    Object.keys(KIT_SQL).map((path) => [path.split("/").pop() as string, path]),
  );
  return names.flatMap((file) => {
    const path = byName.get(file);
    return path ? [{ path, file }] : [];
  });
}

/**
 * 4.94.4 — applique au maximum `maxFiles` fichiers canoniques manquants.
 * Le registre et le verrou SQL rendent l'opération sûre entre plusieurs
 * instances serveur. `force` ne rejoue jamais un fichier déjà validé.
 */
export async function ensureKitSchema(options: EnsureKitSchemaOptions | boolean = {}): Promise<KitSchemaStatus> {
  const normalized = typeof options === "boolean" ? { force: options } : options;
  const maxFiles = Math.max(1, Math.min(10, Math.trunc(normalized.maxFiles ?? 1)));
  const ownerToken = crypto.randomUUID();
  const bootstrap = await bootstrapStatus();
  if (!bootstrap.registry_available || !bootstrap.executor_available) return readStatus();
  if (!bootstrap.lock_available && !(await ensureDurableLock())) return readStatus();
  if (!(await claimFile(GLOBAL_LOCK_KEY, ownerToken))) return readStatus();
  try {
    // Relire après le verrou : un autre appel a pu terminer entre-temps.
    const initial = await readStatus();
    if (!initial.bootstrap.available) return initial;
    if (await adoptInstallerFiles(initial)) {
      const adopted = await readStatus();
      if (adopted.missing.length === 0) return adopted;
    }
    if (initial.missing.length === 0) return initial;
    const filesByName = new Map(kitFiles().map((entry) => [entry.file, entry]));
    // 4.110.1 — socle puis introspection (0027/0028) en premier pour que
    // l'audit fonctionne ; les fichiers en échec passent en dernier et ne
    // bloquent plus les suivants (retentés au prochain passage).
    const PRIORITY = ["0011_kit_auto_bootstrap_4946.sql", "0027_kit_schema_introspect_41090.sql", "0028_kit_schema_objects_41100.sql"];
    const failedSet = new Set(initial.files.filter((f) => f.status === "failed").map((f) => f.file));
    const rank = (f: string) => (PRIORITY.includes(f) ? PRIORITY.indexOf(f) - 10 : failedSet.has(f) ? 1 : 0);
    const queue = [...initial.missing].sort((a, b) => rank(a) - rank(b));
    let processed = 0;
    for (const file of queue) {
      if (processed >= maxFiles) break;
      const entry = filesByName.get(file);
      if (!entry) continue;
      const changed = await applyOne(entry.path, entry.file);
      if (changed) processed++;
    }
    return readStatus();
  } finally {
    await releaseFile(GLOBAL_LOCK_KEY, ownerToken);
  }
}

/** État strictement en lecture seule, toujours relu du registre durable. */
export async function kitSchemaStatus(_noCache = false): Promise<KitSchemaStatus> {
  try {
    return await readStatus();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const files = CANONICAL_KIT_FILES.map((file) => ({ file, key: REGISTRY_PREFIX + file, status: "pending" as const }));
    return {
      success: false,
      state: "error",
      bootstrap: {
        available: false,
        registry_available: false,
        executor_available: false,
        lock_available: false,
        message: "Le diagnostic du socle SQL a échoué.",
      },
      bundle: bundleInfo(),
      files,
      applied: [],
      missing: [...CANONICAL_KIT_FILES],
      last_applied_at: null,
      changed: [],
      progress: makeProgress(files, []),
      message: `État du schéma du kit indisponible : ${message}`,
    };
  }
}

/** Vrai si un verrou durable actif existe, quelle que soit l'instance serveur. */
export async function kitSchemaInstallRunning(): Promise<boolean> {
  return (await readLocks()).length > 0;
}

/**
 * 4.109.0 — verrou et registre partagés avec l'audit/rattrapage du schéma
 * (kit-schema-audit.server.ts). Un seul verrou global : jamais d'installation
 * de fichiers et de rattrapage en même temps.
 */
export async function withKitSchemaLock<T>(fn: () => Promise<T>): Promise<T | null> {
  const bootstrap = await bootstrapStatus();
  if (!bootstrap.registry_available || !bootstrap.executor_available) return null;
  if (!bootstrap.lock_available && !(await ensureDurableLock())) return null;
  const ownerToken = crypto.randomUUID();
  if (!(await claimFile(GLOBAL_LOCK_KEY, ownerToken))) return null;
  try {
    return await fn();
  } finally {
    await releaseFile(GLOBAL_LOCK_KEY, ownerToken);
  }
}

export async function recordKitSchemaEntry(key: string, sql: string, ok: boolean, durationMs: number, error?: string) {
  await recordFile(key, await sha256(sql), ok ? "applied" : "failed", durationMs, error);
}
