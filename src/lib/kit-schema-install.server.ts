/**
 * Server-only. 4.92.1 — Installation autonome du schéma du kit d'intégration.
 *
 * Problème résolu : la diffusion GitHub n'applique le SQL que si la boutique a
 * renseigné SUPABASE_DB_URL. La plupart ne l'ont pas : le code du kit arrivait
 * sans ses tables (PGRST205 côté panel). Chaque boutique embarque désormais le
 * SQL du kit dans son bundle serveur et l'applique elle-même via la fonction
 * SECURITY DEFINER public.exec_migration_sql (EXECUTE réservé à service_role).
 *
 * Registre partagé : public.schema_migrations (filename = "kit_<fichier>").
 * Les fichiers du kit sont idempotents, donc un double passage est sans effet.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/** SQL du kit embarqué au build (aucune lecture disque dans le Worker). */
const KIT_SQL = import.meta.glob("/drizzle/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const REGISTRY_PREFIX = "kit_";
const BOOTSTRAP_FILE = "0005_bootstrap_kit_schema_installer_4921.sql";

export type KitSchemaFile = {
  file: string;
  key: string;
  status: "applied" | "pending" | "failed";
  error?: string;
  /** 4.93.2 — information non bloquante (ex. policies de stockage à adapter à la main). */
  notice?: string;
};

export type KitSchemaStatus = {
  success: boolean;
  /** ok = tout est installé ; unavailable = le socle SQL doit être amorcé une fois. */
  state: "ok" | "pending" | "unavailable" | "error";
  bootstrap: {
    available: boolean;
    registry_available: boolean;
    executor_available: boolean;
    message: string;
  };
  files: KitSchemaFile[];
  applied: string[];
  missing: string[];
  last_applied_at: string | null;
  message: string;
};

function kitFiles() {
  return Object.keys(KIT_SQL)
    .sort()
    .map((path) => ({ path, file: path.split("/").pop() as string }))
    // Ce fichier crée l'exécuteur lui-même et doit être appliqué par le canal
    // privilégié Lovable Cloud / workflow, jamais depuis l'exécuteur en cours.
    .filter(({ file }) => file !== BOOTSTRAP_FILE);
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
      const end = nl === -1 ? sql.length : nl;
      buf += sql.slice(i, end);
      i = end;
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? sql.length : end + 2;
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
      const m = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(rest);
      if (m) {
        tag = m[0];
        buf += tag;
        i += tag.length;
        continue;
      }
    }
    if (c === ";") {
      const stmt = buf.trim();
      if (stmt) out.push(stmt);
      buf = "";
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  const last = buf.trim();
  if (last) out.push(last);
  return out.filter((s) => s.replace(/--[^\n]*/g, "").trim().length > 0);
}

/**
 * Codes « l'objet existe déjà » : les anciens fichiers du kit ne sont pas tous
 * écrits en IF NOT EXISTS. Sur une boutique déjà installée, ces erreurs sont
 * normales et ne doivent pas faire échouer le rattrapage.
 */
const BENIGN_CODES = new Set(["42710", "42P07", "42P06", "42701", "42723", "42P16", "23505"]);

/**
 * 4.93.4 — Fonctions optionnelles : certaines boutiques n'ont pas toutes les
 * tables du kit (ex. le jeu Rocket : rocket_rounds, rocket_bets,
 * rocket_bankroll_ledger). Une policy ou un index visant une table absente
 * n'est JAMAIS une erreur d'installation : l'instruction est ignorée et
 * signalée, le fichier continue et reste enregistré une seule fois.
 * Aucune table métier n'est créée, aucun RLS désactivé, aucun droit ajouté.
 */
const OPTIONAL_CODES = new Set(["42P01", "42703"]);

function isOptionalMissing(code: string, message: string) {
  if (OPTIONAL_CODES.has(code)) return true;
  const m = message.toLowerCase();
  return (
    (m.includes("does not exist") || m.includes("n'existe pas")) &&
    (m.includes("relation") || m.includes("column") || m.includes("colonne"))
  );
}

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

function isMissingExecFunction(message: string) {
  const m = message.toLowerCase();
  return (
    m.includes("pgrst202") ||
    m.includes("could not find the function") ||
    (m.includes("exec_migration_sql") && m.includes("does not exist"))
  );
}

async function bootstrapStatus() {
  const db = supabaseAdmin as any;
  const [{ error: registryError }, { error: executorError }] = await Promise.all([
    db.from("schema_migrations").select("filename, status").limit(1),
    db.rpc("exec_migration_sql", { p_sql: "SELECT 1" }),
  ]);
  const registryAvailable = !registryError;
  const executorAvailable = !executorError;
  const available = registryAvailable && executorAvailable;
  const missing = [
    !registryAvailable ? "registre public.schema_migrations" : "",
    !executorAvailable ? "fonction public.exec_migration_sql" : "",
  ].filter(Boolean);
  return {
    available,
    registry_available: registryAvailable,
    executor_available: executorAvailable,
    message: available
      ? "Socle d'installation disponible."
      : `Amorçage SQL requis : ${missing.join(" et ")}. Republiez la boutique après avoir appliqué la migration d'amorçage 4.92.1.`,
  };
}

async function readRegistry() {
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("schema_migrations")
    .select("filename, status, error, applied_at")
    .like("filename", `${REGISTRY_PREFIX}%`);
  if (error) return { rows: [] as any[], error: error.message };
  return { rows: (data ?? []) as any[], error: null as string | null };
}

async function recordFile(key: string, checksum: string, status: string, durationMs: number, err?: string) {
  const db = supabaseAdmin as any;
  const row = {
    filename: key,
    checksum,
    status,
    error: err ?? null,
    duration_ms: Math.max(0, Math.round(durationMs)),
    applied_at: new Date().toISOString(),
  };
  const { error } = await db.from("schema_migrations").upsert(row, { onConflict: "filename" });
  if (error) {
    // Certaines boutiques n'ont pas de contrainte d'unicité sur filename.
    await db.from("schema_migrations").delete().eq("filename", key);
    await db.from("schema_migrations").insert(row);
  }
}

let cache: { at: number; value: KitSchemaStatus } | null = null;
let running: Promise<KitSchemaStatus> | null = null;
const CACHE_MS = 60_000;

/**
 * 4.93.1 — Suivi de l'installation en cours. Une réinstallation peut dépasser
 * le délai HTTP : le panel doit pouvoir relire l'état courant sans relancer
 * les fichiers. `progress` est publié après chaque fichier.
 */
let progress: KitSchemaStatus | null = null;

/** Invalide le cache de lecture pour que bridge.schema.status voie l'avancée. */
function invalidateStatusCache() {
  statusCache = null;
}

function snapshot(
  files: KitSchemaFile[],
  all: { file: string }[],
  bootstrap: KitSchemaStatus["bootstrap"],
  lastApplied: string | null,
): KitSchemaStatus {
  const seen = new Set(files.map((f) => f.file));
  const pending: KitSchemaFile[] = all
    .filter(({ file }) => !seen.has(file))
    .map(({ file }) => ({ file, key: REGISTRY_PREFIX + file, status: "pending" as const }));
  const merged = [...files, ...pending];
  const missing = merged.filter((r) => r.status !== "applied").map((r) => r.file);
  return {
    success: false,
    state: "pending",
    bootstrap,
    files: merged,
    applied: merged.filter((r) => r.status === "applied").map((r) => r.file),
    missing,
    last_applied_at: lastApplied,
    message: `Installation du schéma du kit en cours : ${merged.length - missing.length}/${merged.length} fichier(s) appliqué(s).`,
  };
}

async function runInstall(force: boolean): Promise<KitSchemaStatus> {
  const db = supabaseAdmin as any;
  const files = kitFiles();
  const bootstrap = await bootstrapStatus();
  if (!bootstrap.available) {
    const pending = files.map(({ file }) => ({
      file,
      key: REGISTRY_PREFIX + file,
      status: "pending" as const,
      error: bootstrap.message,
    }));
    console.error(`[kit schéma] ${bootstrap.message}`);
    return {
      success: false,
      state: "unavailable",
      bootstrap,
      files: pending,
      applied: [],
      missing: files.map(({ file }) => file),
      last_applied_at: null,
      message: bootstrap.message,
    };
  }
  const { rows, error: regError } = await readRegistry();
  const done = new Map<string, any>();
  for (const r of rows) done.set(String(r.filename), r);

  const result: KitSchemaFile[] = [];
  let unavailable = false;
  let lastApplied: string | null = null;

  // 4.93.1 — publie l'état après chaque fichier et invalide le cache de lecture.
  const publish = () => {
    progress = snapshot(result, files, bootstrap, lastApplied);
    invalidateStatusCache();
  };
  publish();

  for (const { path, file } of files) {
    const key = REGISTRY_PREFIX + file;
    const known = done.get(key);
    if (known?.status === "applied" && !force) {
      result.push({ file, key, status: "applied" });
      if (known.applied_at && (!lastApplied || known.applied_at > lastApplied)) lastApplied = known.applied_at;
      publish();
      continue;
    }
    if (unavailable) {
      result.push({ file, key, status: "pending" });
      continue;
    }

    const sql = KIT_SQL[path] ?? "";
    const checksum = await sha256(sql);
    const started = Date.now();
    let failure: string | null = null;
    let skipped = 0;
    let managedSkipped = 0;
    let optionalSkipped = 0;

    for (const statement of splitSqlStatements(sql)) {
      // 4.93.2 — jamais de modification du schéma storage (ou autre schéma
      // géré) depuis le kit : l'instruction est écartée, pas exécutée.
      if (targetsManagedSchema(statement)) {
        managedSkipped++;
        continue;
      }
      const { error } = await db.rpc("exec_migration_sql", { p_sql: statement });
      if (!error) continue;
      const code = String(error.code ?? "");
      const message = `${code} ${error.message ?? ""}`.trim();
      if (isMissingExecFunction(message)) {
        unavailable = true;
        failure = "outil d'application SQL absent (public.exec_migration_sql)";
        break;
      }
      if (isBenign(code, String(error.message ?? ""))) {
        skipped++;
        continue;
      }
      // 4.93.4 — fonction optionnelle absente (ex. jeu Rocket) : jamais une
      // erreur d'installation, l'instruction est simplement ignorée.
      if (isOptionalMissing(code, String(error.message ?? ""))) {
        optionalSkipped++;
        continue;
      }
      // 4.93.2 — message clair pour une table système protégée.
      failure = translateSystemTableError(code, String(error.message ?? "")) ?? message;
      break;
    }

    // 4.93.2 — les instructions storage.* écartées sont signalées sans
    // bloquer le fichier ni les suivants : action manuelle distincte.
    const managedNotice =
      managedSkipped > 0
        ? `${managedSkipped} instruction(s) visant le stockage géré (storage.*) écartée(s) : ` +
          "adaptation manuelle à prévoir, hors réinstallation du kit."
        : null;
    // 4.93.4 — instructions visant une fonction optionnelle absente.
    const optionalNotice =
      optionalSkipped > 0
        ? `${optionalSkipped} instruction(s) visant une fonction optionnelle absente ` +
          "(table non installée sur cette boutique) ignorée(s) : ce n'est pas une erreur."
        : null;
    const notice = [managedNotice, optionalNotice].filter(Boolean).join(" ") || null;
    if (notice) console.info(`[kit schéma] ${file} : ${notice}`);

    const duration = Date.now() - started;
    if (failure) {
      result.push({ file, key, status: unavailable ? "pending" : "failed", error: failure, notice: managedNotice ?? undefined });
      console.error(`[kit schéma] ${file} non appliqué : ${failure}`);
      if (!unavailable && !regError) await recordFile(key, checksum, "failed", duration, failure);
      publish();
      continue;
    }

    result.push({ file, key, status: "applied", notice: managedNotice ?? undefined });
    if (skipped > 0) console.info(`[kit schéma] ${file} : ${skipped} objet(s) déjà présent(s), ignoré(s).`);
    lastApplied = new Date().toISOString();
    if (!regError) await recordFile(key, checksum, "applied", duration);
    publish();
  }

  const missing = result.filter((r) => r.status !== "applied").map((r) => r.file);
  const state: KitSchemaStatus["state"] = unavailable
    ? "unavailable"
    : result.some((r) => r.status === "failed")
      ? "error"
      : missing.length > 0
        ? "pending"
        : "ok";

  const message =
    state === "ok"
      ? "Schéma du kit installé."
      : state === "unavailable"
        ? `Schéma non installable automatiquement (outil SQL interne absent). À appliquer une fois à la main : ${missing.join(", ")}.`
        : state === "error"
          ? `Une partie du schéma du kit n'a pas pu être appliquée : ${missing.join(", ")}.`
          : `Schéma du kit incomplet : ${missing.join(", ")}.`;

  if (state !== "ok") console.error(`[kit schéma] ${message}`);

  return {
    success: state === "ok",
    state,
    bootstrap,
    files: result,
    applied: result.filter((r) => r.status === "applied").map((r) => r.file),
    missing,
    last_applied_at: lastApplied,
    message,
  };
}

/**
 * Installe ce qui manque. 4.93.1 : verrou global par isolat — une seconde
 * demande rejoint le suivi en cours et reçoit l'état courant sans rejouer
 * aucun fichier. Le verrou est toujours libéré, même en cas d'erreur.
 */
export async function ensureKitSchema(force = false): Promise<KitSchemaStatus> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (running) return progress ?? running;
  invalidateStatusCache();
  running = runInstall(force)
    .then((value) => {
      cache = { at: Date.now(), value };
      return value;
    })
    .catch((e) => {
      const message = e instanceof Error ? e.message : String(e);
      console.error("[kit schéma] installation impossible :", message);
      const value: KitSchemaStatus = {
        success: false,
        state: "error",
        bootstrap: {
          available: false,
          registry_available: false,
          executor_available: false,
          message: "Le diagnostic du socle SQL a échoué.",
        },
        files: [],
        applied: [],
        missing: kitFiles().map((f) => f.file),
        last_applied_at: null,
        message: `Installation du schéma du kit impossible : ${message}`,
      };
      cache = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      running = null;
      progress = null;
      invalidateStatusCache();
    });
  return running;
}

/**
 * 4.93.0 — État du schéma en LECTURE SEULE : une lecture du registre + un
 * diagnostic du socle, mis en cache 60 s. Un simple statut ne relance jamais
 * d'installation (c'est bridge.schema.install qui installe).
 */
let statusCache: { at: number; value: KitSchemaStatus } | null = null;
let statusRunning: Promise<KitSchemaStatus> | null = null;

async function readStatus(): Promise<KitSchemaStatus> {
  const files = kitFiles();
  const [bootstrap, registry] = await Promise.all([bootstrapStatus(), readRegistry()]);
  const done = new Map<string, any>();
  for (const r of registry.rows) done.set(String(r.filename), r);

  let lastApplied: string | null = null;
  const result: KitSchemaFile[] = files.map(({ file }) => {
    const key = REGISTRY_PREFIX + file;
    const known = done.get(key);
    if (known?.status === "applied") {
      if (known.applied_at && (!lastApplied || known.applied_at > lastApplied)) lastApplied = known.applied_at;
      return { file, key, status: "applied" as const };
    }
    if (known?.status === "failed") {
      return { file, key, status: "failed" as const, error: String(known.error ?? "") };
    }
    return { file, key, status: "pending" as const, error: bootstrap.available ? undefined : bootstrap.message };
  });

  const missing = result.filter((r) => r.status !== "applied").map((r) => r.file);
  const state: KitSchemaStatus["state"] = !bootstrap.available
    ? "unavailable"
    : result.some((r) => r.status === "failed")
      ? "error"
      : missing.length > 0
        ? "pending"
        : "ok";

  const message =
    state === "ok"
      ? "Schéma du kit installé."
      : state === "unavailable"
        ? `Schéma non installable automatiquement (outil SQL interne absent). À appliquer une fois à la main : ${missing.join(", ")}.`
        : state === "error"
          ? `Une partie du schéma du kit n'a pas pu être appliquée : ${missing.join(", ")}.`
          : `Schéma du kit incomplet : ${missing.join(", ")}.`;

  return {
    success: state === "ok",
    state,
    bootstrap,
    files: result,
    applied: result.filter((r) => r.status === "applied").map((r) => r.file),
    missing,
    last_applied_at: lastApplied,
    message,
  };
}

/** État du schéma : lecture seule, cache 60 s, aucune installation déclenchée. */
export async function kitSchemaStatus(force = false): Promise<KitSchemaStatus> {
  if (!force && statusCache && Date.now() - statusCache.at < CACHE_MS) return statusCache.value;
  if (statusRunning) return statusRunning;
  statusRunning = readStatus()
    .then((value) => {
      statusCache = { at: Date.now(), value };
      return value;
    })
    .catch((e) => {
      const message = e instanceof Error ? e.message : String(e);
      const value: KitSchemaStatus = {
        success: false,
        state: "error",
        bootstrap: {
          available: false,
          registry_available: false,
          executor_available: false,
          message: "Le diagnostic du socle SQL a échoué.",
        },
        files: [],
        applied: [],
        missing: kitFiles().map((f) => f.file),
        last_applied_at: null,
        message: `État du schéma du kit indisponible : ${message}`,
      };
      statusCache = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      statusRunning = null;
    });
  return statusRunning;
}

/** 4.93.1 — vrai tant qu'une installation est en cours dans cet isolat. */
export function kitSchemaInstallRunning(): boolean {
  return running !== null;
}

/** Déclenchement « au mieux » : n'échoue jamais, ne bloque pas l'appelant. */
export function ensureKitSchemaInBackground() {
  void ensureKitSchema().catch(() => {});
}
