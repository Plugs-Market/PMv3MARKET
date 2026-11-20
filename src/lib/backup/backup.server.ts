/**
 * Sauvegardes automatiques Google Drive (portage des edge functions
 * `admin-backup` et `backup-run`).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import {
  BACKUP_EXPORTABLE_TABLES,
  discoverExtraTables,
  isMissingTableError,
} from "@/lib/database/backup-tables";

const GATEWAY_BASE = "https://connector-gateway.lovable.dev/google_drive";

const EXPORTABLE_TABLES = BACKUP_EXPORTABLE_TABLES;
/**
 * Une exécution qui n'a plus donné signe de vie depuis ce délai est
 * considérée comme interrompue. Chaque lot met `updated_at` à jour, donc
 * 3 minutes suffisent largement.
 */
const STALE_RUN_MS = 3 * 60 * 1000;


function driveHeaders(extra: Record<string, string> = {}) {
  return {
    Authorization: `Bearer ${process.env["LOVABLE_API_KEY"] || ""}`,
    "X-Connection-Api-Key": process.env["GOOGLE_DRIVE_API_KEY"] || "",
    ...extra,
  };
}

/** Codes d'erreur Google Drive stables, avec un message qui dit quoi faire. */
export class DriveError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function driveErrorFromResponse(status: number, body: string): DriveError {
  const text = (body || "").toLowerCase();
  if (status === 401 || text.includes("invalid_grant") || text.includes("token expired")) {
    return new DriveError(
      "drive_token_expired",
      "drive_token_expired : l'autorisation Google Drive a expiré. Reconnecte Google Drive dans les intégrations.",
    );
  }
  if (status === 403 && (text.includes("quota") || text.includes("storagequotaexceeded"))) {
    return new DriveError(
      "drive_quota_exceeded",
      "drive_quota_exceeded : l'espace Google Drive est plein. Libère de la place ou change de compte.",
    );
  }
  if (status === 403) {
    return new DriveError(
      "drive_permission_denied",
      "drive_permission_denied : le compte Google Drive n'a pas le droit d'écrire. Reconnecte-le avec les autorisations de fichiers.",
    );
  }
  if (status === 404) {
    return new DriveError(
      "drive_folder_missing",
      "drive_folder_missing : le dossier de sauvegarde est introuvable sur Google Drive. Il sera recréé au prochain essai.",
    );
  }
  return new DriveError("drive_error", `drive_error : Google Drive a répondu ${status}. ${body?.slice(0, 200) || ""}`);
}

function assertDriveConfigured() {
  if (!process.env["LOVABLE_API_KEY"] || !process.env["GOOGLE_DRIVE_API_KEY"]) {
    throw new DriveError(
      "drive_not_connected",
      "drive_not_connected : Google Drive n'est pas connecté à cette boutique. Connecte Google Drive puis republie l'application.",
    );
  }
}

/** 4.110.2 — sauvegardes centralisées sur le Drive de PMV2 KEY : la boutique n'a plus besoin de Google Drive. */
export function driveConnected(): boolean {
  return !!process.env["LOVABLE_API_KEY"] && !!process.env["GOOGLE_DRIVE_API_KEY"];
}
const MANAGED_BY_PANEL = {
  success: true,
  skipped: "managed_by_panel",
  managed_by_panel: true,
  message: "Sauvegardes gérées par PMV2 KEY : Google Drive n'est pas nécessaire sur cette boutique.",
};

/** Sans Drive : coupe les sauvegardes locales (réglages et historique conservés). */
export async function disableLocalBackupIfNoDrive(): Promise<boolean> {
  if (driveConnected()) return false;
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

async function verifyDriveConnection() {
  assertDriveConfigured();
  const response = await fetch(`${GATEWAY_BASE}/drive/v3/about?fields=user`, { headers: driveHeaders() });
  if (!response.ok) throw driveErrorFromResponse(response.status, await response.text());
}


async function updateProgress(historyId: string | undefined, patch: Record<string, unknown>) {
  if (!historyId) return;
  await (supabaseAdmin as any).from("backup_history").update({
    ...patch,
    updated_at: new Date().toISOString(),
  }).eq("id", historyId);
}


/**
 * 4.92.2 — Un identifiant de dossier mémorisé peut provenir d'une ancienne
 * connexion Google Drive. Dans ce cas Drive répond 403/404 alors que le
 * connecteur actuel est parfaitement valide : on oublie l'identifiant périmé
 * et on repart du nom du dossier, sans jamais rien supprimer côté Drive.
 */
function isStaleFolderResponse(status: number, body: string): boolean {
  const t = (body || "").toLowerCase();
  return (
    status === 403 ||
    status === 404 ||
    t.includes("notfound") ||
    t.includes("not found") ||
    t.includes("forbidden") ||
    t.includes("insufficientpermissions")
  );
}

function isRepairableDriveError(e: unknown): boolean {
  return e instanceof DriveError && ["drive_folder_missing", "drive_permission_denied"].includes(e.code);
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function findFolderByName(name: string): Promise<string | null> {
  const q = encodeURIComponent(
    `name='${escapeDriveQuery(name)}' and trashed=false and mimeType='application/vnd.google-apps.folder'`,
  );
  const r = await fetch(`${GATEWAY_BASE}/drive/v3/files?q=${q}&fields=files(id)&pageSize=1&orderBy=createdTime`, {
    headers: driveHeaders(),
  });
  if (!r.ok) return null;
  const j: any = await r.json();
  return j.files?.[0]?.id ?? null;
}

async function createRootFolder(name: string): Promise<string> {
  const create = await fetch(`${GATEWAY_BASE}/drive/v3/files?fields=id`, {
    method: "POST",
    headers: driveHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!create.ok) {
    throw new DriveError(
      "drive_folder_unrecoverable",
      `drive_folder_unrecoverable : l'ancien dossier de sauvegarde mémorisé n'a pas pu être remplacé sur le Google Drive actuellement connecté (${create.status}).`,
    );
  }
  const cj: any = await create.json();
  return cj.id;
}

async function persistFolderId(settings: any, folderId: string | null) {
  if (settings?.drive_folder_id === folderId) return;
  settings.drive_folder_id = folderId;
  if (!settings?.id) return;
  await (supabaseAdmin as any).from("backup_settings").update({ drive_folder_id: folderId }).eq("id", settings.id);
}

/** Résout (et répare si besoin) le dossier de sauvegarde du Drive connecté. */
async function resolveBackupFolder(settings: any): Promise<string> {
  const name = settings?.drive_folder_name || "Backups PMv2";
  const existing = settings?.drive_folder_id || null;

  if (existing) {
    const r = await fetch(`${GATEWAY_BASE}/drive/v3/files/${existing}?fields=id,trashed`, {
      headers: driveHeaders(),
    });
    if (r.ok) {
      const j: any = await r.json();
      if (!j.trashed) return existing;
    } else {
      const body = await r.text();
      if (!isStaleFolderResponse(r.status, body)) throw driveErrorFromResponse(r.status, body);
    }
    // Identifiant périmé uniquement : on l'oublie, rien n'est supprimé sur Drive.
    await persistFolderId(settings, null);
  }

  const found = await findFolderByName(name);
  const id = found ?? (await createRootFolder(name));
  await persistFolderId(settings, id);
  return id;
}

/** Une seule nouvelle tentative après réparation du dossier (jamais de boucle). */
async function withFolderRepair<T>(settings: any, run: (folderId: string) => Promise<T>): Promise<T> {
  const folderId = await resolveBackupFolder(settings);
  try {
    return await run(folderId);
  } catch (e) {
    if (!isRepairableDriveError(e)) throw e;
    await persistFolderId(settings, null);
    const repaired = await resolveBackupFolder(settings);
    return await run(repaired);
  }
}

/** Lecture paginée : PostgREST plafonne chaque requête, il faut boucler. */
const PAGE_SIZE = 1000;

async function fetchAllRows(table: string): Promise<{ rows: any[]; error?: any }> {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await (supabaseAdmin as any)
      .from(table)
      .select("*")
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { rows, error };
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return { rows };
}

/** Nombre de tables lues simultanément : l'export était le goulot d'étranglement. */
const EXPORT_CONCURRENCY = 8;
/** La progression n'est plus écrite table par table (trop d'allers-retours). */
const PROGRESS_MIN_INTERVAL_MS = 1500;

/* ------------------------------------------------------------------ */
/* Médias (fichiers des espaces de stockage)                           */
/* ------------------------------------------------------------------ */

const MEDIA_FOLDER = "medias";
const MEDIA_MAX_FILES = 60;
const MEDIA_MAX_MS = 25_000;

type MediaFile = { bucket: string; path: string; size: number; mime: string | null; updated_at: string | null };

function driveName(path: string) {
  return path.replace(/\//g, "__");
}

async function ensureChildFolder(parentId: string, name: string): Promise<string> {
  const q = encodeURIComponent(
    `'${parentId}' in parents and trashed=false and name='${name.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder'`,
  );
  const r = await fetch(`${GATEWAY_BASE}/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`, {
    headers: driveHeaders(),
  });
  if (r.ok) {
    const j: any = await r.json();
    if (j.files?.[0]?.id) return j.files[0].id;
  }
  const create = await fetch(`${GATEWAY_BASE}/drive/v3/files?fields=id`, {
    method: "POST",
    headers: driveHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ name, parents: [parentId], mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!create.ok) throw driveErrorFromResponse(create.status, await create.text());
  return ((await create.json()) as any).id;
}

async function listDriveFiles(folderId: string): Promise<Map<string, { id: string; size: number }>> {
  const out = new Map<string, { id: string; size: number }>();
  let pageToken = "";
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  for (let i = 0; i < 40; i++) {
    const url =
      `${GATEWAY_BASE}/drive/v3/files?q=${q}&pageSize=1000&fields=nextPageToken,files(id,name,size)` +
      (pageToken ? `&pageToken=${pageToken}` : "");
    const r = await fetch(url, { headers: driveHeaders() });
    if (!r.ok) break;
    const j: any = await r.json();
    for (const f of j.files || []) out.set(f.name, { id: f.id, size: Number(f.size || 0) });
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

/** Liste récursive d'un bucket de stockage. */
async function listBucketFiles(bucket: string, prefix = ""): Promise<MediaFile[]> {
  const out: MediaFile[] = [];
  const data: any[] = [];
  for (let offset = 0; offset < 200_000; offset += 1000) {
    const { data: page, error } = await (supabaseAdmin as any).storage
      .from(bucket)
      .list(prefix, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error || !page) break;
    data.push(...page);
    if (page.length < 1000) break;
  }
  for (const entry of data) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (!entry.id && !entry.metadata) {
      out.push(...(await listBucketFiles(bucket, path)));
    } else {
      out.push({
        bucket,
        path,
        size: Number(entry.metadata?.size || 0),
        mime: entry.metadata?.mimetype || null,
        updated_at: entry.updated_at || null,
      });
    }
  }
  return out;
}

async function listAllMedia(only: string[] = []): Promise<MediaFile[]> {
  const { data: buckets } = await (supabaseAdmin as any).storage.listBuckets();
  const names = (buckets || [])
    .map((b: any) => b.name || b.id)
    .filter((n: string) => !only.length || only.includes(n));
  const lists = await Promise.all(names.map((n: string) => listBucketFiles(n)));
  return lists.flat();
}

async function uploadBinaryToDrive(folderId: string, name: string, bytes: Uint8Array, mime: string) {
  const boundary = "lovable_media_" + crypto.randomUUID();
  const metadata = JSON.stringify({ name, parents: [folderId] });
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const body = new Blob([head, bytes as unknown as BlobPart, tail]);
  const r = await fetch(`${GATEWAY_BASE}/upload/drive/v3/files?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: driveHeaders({ "Content-Type": `multipart/related; boundary=${boundary}` }),
    body,
  });
  if (!r.ok) throw driveErrorFromResponse(r.status, await r.text());
  return (await r.json()) as any;
}

/* ------------------------------------------------------------------ */
/* Index des fichiers déjà copiés (évite tout renvoi inutile)          */
/* ------------------------------------------------------------------ */

async function loadMediaIndex(buckets: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let from = 0; ; from += PAGE_SIZE) {
    let q = (supabaseAdmin as any).from("backup_media_index").select("bucket,path,size").range(from, from + PAGE_SIZE - 1);
    if (buckets.length) q = q.in("bucket", buckets);
    const { data, error } = await q;
    if (error) break;
    const batch = data || [];
    for (const row of batch) out.set(`${row.bucket}/${row.path}`, Number(row.size || 0));
    if (batch.length < PAGE_SIZE) break;
  }
  return out;
}

async function rememberMediaFile(bucket: string, path: string, size: number, driveFileId: string | null) {
  await (supabaseAdmin as any).from("backup_media_index").upsert(
    { bucket, path, size, drive_file_id: driveFileId, uploaded_at: new Date().toISOString() },
    { onConflict: "bucket,path" },
  );
}

/** Dossiers de stockage disponibles + nombre de fichiers déjà sauvegardés. */
export async function listMediaBuckets() {
  const { data: buckets } = await (supabaseAdmin as any).storage.listBuckets();
  return (buckets || []).map((b: any) => ({ name: b.name || b.id, public: !!b.public }));
}

/* ------------------------------------------------------------------ */
/* Sauvegarde manuelle des médias                                      */
/* ------------------------------------------------------------------ */

const MEDIA_UPLOAD_CONCURRENCY = 4;

/**
 * Copie incrémentale des fichiers médias vers Drive.
 * Travaille par lots budgetés et se relance toute seule tant qu'il reste
 * des fichiers à envoyer.
 */
export async function runMediaBackup(historyId: string): Promise<any> {
  const settings = await getOrCreateBackupSettings();

  const started = Date.now();
  try {
    await verifyDriveConnection();
    const selected: string[] = Array.isArray(settings.media_buckets) ? settings.media_buckets : [];
    await updateProgress(historyId, { phase: "Inventaire des fichiers", progress_percent: 3 });
    const media = await listAllMedia(selected);
    const index = await loadMediaIndex(selected);

    // 4.92.2 : le dossier est résolu (et réparé si l'ancien id est périmé) ici.
    const { folderId, mediaRoot } = await withFolderRepair(settings, async (fid) => ({
      folderId: fid,
      mediaRoot: await ensureChildFolder(fid, MEDIA_FOLDER),
    }));
    void folderId;
    const bucketsInScope = [...new Set(media.map((m) => m.bucket))];
    const folderByBucket = new Map<string, string>();
    for (const b of bucketsInScope) {
      const fid = await ensureChildFolder(mediaRoot, b);
      folderByBucket.set(b, fid);
      // Premier passage sur un dossier : on relit Drive pour ne pas dupliquer.
      const alreadyKnown = [...index.keys()].some((k) => k.startsWith(`${b}/`));
      if (!alreadyKnown) {
        const remote = await listDriveFiles(fid);
        for (const [name, info] of remote) {
          const path = name.replace(/__/g, "/");
          index.set(`${b}/${path}`, info.size);
          await rememberMediaFile(b, path, info.size, info.id);
        }
      }
    }

    const todo = media.filter((f) => {
      const known = index.get(`${f.bucket}/${f.path}`);
      return known === undefined || (f.size > 0 && known !== f.size);
    });

    const { data: histRow } = await (supabaseAdmin as any)
      .from("backup_history").select("media_done,size_bytes").eq("id", historyId).maybeSingle();
    let uploaded = Number(histRow?.media_done || 0);
    let bytesTotal = Number(histRow?.size_bytes || 0);
    const errors: string[] = [];
    let processed = 0;
    let budgetReached = false;

    for (let i = 0; i < todo.length; i += MEDIA_UPLOAD_CONCURRENCY) {
      if (Date.now() - started > MEDIA_MAX_MS || processed >= MEDIA_MAX_FILES) {
        budgetReached = true;
        break;
      }
      const batch = todo.slice(i, i + MEDIA_UPLOAD_CONCURRENCY);
      await Promise.all(
        batch.map(async (f) => {
          try {
            const { data: blob, error } = await (supabaseAdmin as any).storage.from(f.bucket).download(f.path);
            if (error || !blob) throw new Error(error?.message || "download failed");
            const buf = new Uint8Array(await blob.arrayBuffer());
            const bucketFolder = folderByBucket.get(f.bucket);
            if (!bucketFolder) throw new Error("Dossier Drive du média introuvable");
            const up = await uploadBinaryToDrive(
              bucketFolder, driveName(f.path), buf, f.mime || "application/octet-stream",
            );
            await rememberMediaFile(f.bucket, f.path, f.size || buf.length, up?.id || null);
            uploaded++;
            bytesTotal += buf.length;
          } catch (e: any) {
            errors.push(`${f.bucket}/${f.path}: ${e?.message || e}`);
          }
          processed++;
        }),
      );
      const remaining = todo.length - processed;
      await updateProgress(historyId, {
        phase: `Copie des photos et vidéos · ${remaining} restant(s)`,
        progress_percent: Math.min(98, 5 + Math.round((uploaded / Math.max(1, uploaded + remaining)) * 93)),
        media_done: uploaded,
        media_total: media.length,
        media_uploaded: uploaded,
        media_pending: remaining,
        size_bytes: bytesTotal,
      });
    }

    const pending = Math.max(0, todo.length - processed);

    if (pending > 0 && budgetReached && errors.length <= 20) {
      await updateProgress(historyId, {
        status: "running",
        phase: `Copie des photos et vidéos · ${pending} restant(s)`,
        media_done: uploaded,
        media_total: media.length,
        media_uploaded: uploaded,
        media_pending: pending,
        size_bytes: bytesTotal,
      });
      // L'hébergement coupe toute tâche de fond dès la réponse envoyée :
      // c'est l'appelant qui redemande le lot suivant (`run-media-continue`).
      return { success: true, continuing: true, history_id: historyId, uploaded, pending };
    }

    const status = errors.length ? "partial" : "success";
    await (supabaseAdmin as any).from("backup_history").update({
      finished_at: new Date().toISOString(),
      status,
      phase: status === "success" ? "Terminée" : "Terminée partiellement",
      progress_percent: 100,
      media_done: uploaded,
      media_total: media.length,
      media_uploaded: uploaded,
      media_pending: pending,
      size_bytes: bytesTotal,
      summary: { media_total: media.length, buckets: bucketsInScope, uploaded, pending, errors: errors.slice(0, 10) },
      error: errors.length ? errors.slice(0, 5).join(" | ") : null,
      updated_at: new Date().toISOString(),
    }).eq("id", historyId);

    await (supabaseAdmin as any).from("backup_settings")
      .update({ last_media_run_at: new Date().toISOString() }).eq("id", settings.id);

    return { success: true, status, uploaded, pending, total: media.length, errors };
  } catch (e: any) {
    const msg = e?.message || String(e);
    const code = e instanceof DriveError ? e.code : undefined;
    await (supabaseAdmin as any).from("backup_history").update({
      finished_at: new Date().toISOString(), status: "error", error: msg,
      phase: "Échec", updated_at: new Date().toISOString(),
    }).eq("id", historyId);
    return { success: false, history_id: historyId, error: msg, ...(code ? { code } : {}) };
  }
}

/** Recopie les médias sauvegardés sur Drive vers les espaces de stockage du site. */
export async function restoreMedia(limit = 60) {
  const started = Date.now();
  const settings = await getOrCreateBackupSettings();
  if (!settings?.drive_folder_id) return { success: false, error: "Aucun dossier de sauvegarde Drive" };
  const selected: string[] = Array.isArray(settings.media_buckets) ? settings.media_buckets : [];

  const mediaRoot = await ensureChildFolder(settings.drive_folder_id, MEDIA_FOLDER);
  const q = encodeURIComponent(
    `'${mediaRoot}' in parents and trashed=false and mimeType='application/vnd.google-apps.folder'`,
  );
  const r = await fetch(`${GATEWAY_BASE}/drive/v3/files?q=${q}&pageSize=100&fields=files(id,name)`, {
    headers: driveHeaders(),
  });
  if (!r.ok) return { success: false, error: `Drive: ${r.status}` };
  const folders: any[] = ((await r.json()) as any).files || [];

  let restored = 0;
  let pending = 0;
  const errors: string[] = [];

  const { data: liveBuckets } = await (supabaseAdmin as any).storage.listBuckets();
  const liveNames = new Set((liveBuckets || []).map((b: any) => b.name || b.id));
  const createdBuckets: string[] = [];

  for (const folder of folders) {
    const bucket = folder.name;
    if (selected.length && !selected.includes(bucket)) continue;
    if (!liveNames.has(bucket)) {
      // Bucket absent sur cette boutique (nouveau VPS) : on le crée public,
      // comme les buckets de médias de la vitrine.
      const { error: cErr } = await (supabaseAdmin as any).storage.createBucket(bucket, { public: true });
      if (cErr && !/exist/i.test(cErr.message || "")) {
        errors.push(`${bucket}: création impossible (${cErr.message})`);
        continue;
      }
      liveNames.add(bucket);
      createdBuckets.push(bucket);
    }
    const existing = new Map((await listBucketFiles(bucket)).map((m) => [m.path, m.size]));
    const driveFiles = await listDriveFiles(folder.id);
    for (const [name, info] of driveFiles) {
      const path = name.replace(/__/g, "/");
      const cur = existing.get(path);
      if (cur !== undefined && (!info.size || cur === info.size)) continue;
      if (restored >= limit || Date.now() - started > MEDIA_MAX_MS) { pending++; continue; }
      try {
        const dl = await fetch(`${GATEWAY_BASE}/drive/v3/files/${info.id}?alt=media`, { headers: driveHeaders() });
        if (!dl.ok) throw new Error(`download ${dl.status}`);
        const buf = new Uint8Array(await dl.arrayBuffer());
        const { error } = await (supabaseAdmin as any).storage
          .from(bucket)
          .upload(path, buf, { upsert: true, contentType: dl.headers.get("content-type") || "application/octet-stream" });
        if (error) throw new Error(error.message);
        restored++;
      } catch (e: any) {
        errors.push(`${bucket}/${path}: ${e?.message || e}`);
        if (errors.length > 20) break;
      }
    }
  }

  return { success: true, restored, pending, errors, created_buckets: createdBuckets };
}

export { relinkMediaUrls } from "./media-relink.server";



async function uploadToDrive(folderId: string, fileName: string, jsonStr: string) {
  const boundary = "lovable_backup_" + crypto.randomUUID();
  const metadata = JSON.stringify({ name: fileName, parents: [folderId], mimeType: "application/json" });
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${jsonStr}\r\n--${boundary}--`;

  const r = await fetch(
    `${GATEWAY_BASE}/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink,size`,
    { method: "POST", headers: driveHeaders({ "Content-Type": `multipart/related; boundary=${boundary}` }), body },
  );
  if (!r.ok) throw driveErrorFromResponse(r.status, await r.text());
  return (await r.json()) as any;
}

async function pruneOld(folderId: string, retention: number) {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and mimeType='application/json'`);
  const r = await fetch(
    `${GATEWAY_BASE}/drive/v3/files?q=${q}&orderBy=createdTime desc&pageSize=200&fields=files(id,name,createdTime)`,
    { headers: driveHeaders() },
  );
  if (!r.ok) return { deleted: 0 };
  const j: any = await r.json();
  const old = (j.files || []).slice(retention);
  let deleted = 0;
  for (const f of old) {
    const d = await fetch(`${GATEWAY_BASE}/drive/v3/files/${f.id}`, { method: "DELETE", headers: driveHeaders() });
    if (d.ok) deleted++;
  }
  return { deleted };
}

/** Exécute une sauvegarde complète (équivalent `backup-run`). */
/** Budget d'une requête de sauvegarde de base : au-delà, on rend la main. */
const DB_MAX_MS = 25_000;

type DbState = {
  tables: string[];
  cursor: number;
  stamp: string;
  parts: string[];
  rows: number;
  bytes: number;
  skipped: string[];
  failed: string[];
};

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

/** Exécute (ou poursuit) une sauvegarde de la base. Toujours synchrone. */
export async function runBackup(trigger: "auto" | "manual" = "manual", force = false, existingHistoryId?: string) {
  if (!driveConnected()) { await disableLocalBackupIfNoDrive(); return MANAGED_BY_PANEL; }
  const settings = await getOrCreateBackupSettings();

  if (trigger === "auto") {
    if (!settings.enabled) return { success: true, skipped: "disabled" };
    if (!force && settings.last_run_at) {
      const elapsed = (Date.now() - new Date(settings.last_run_at).getTime()) / 3600000;
      if (elapsed < settings.frequency_hours - 0.05) {
        return { success: true, skipped: "interval", elapsed_h: elapsed.toFixed(2) };
      }
    }
    // Jamais deux exécutions en parallèle : la file durable a la priorité.
    if (await hasActiveBackupJob()) return { success: true, skipped: "busy" };
  }

  await closeStaleRuns();

  let histId = existingHistoryId;
  if (!histId) {
    const { data: histRow } = await (supabaseAdmin as any)
      .from("backup_history").insert({
        trigger,
        kind: "db",
        status: "running",
        phase: "Vérification de Google Drive",
        progress_percent: 1,
        updated_at: new Date().toISOString(),
      }).select("id").single();
    histId = histRow?.id;
  }

  // En automatique on enchaîne les lots jusqu'au bout dans la même requête.
  let last: any = await runBackupChunk(histId!, settings);
  if (trigger === "auto") {
    let guard = 0;
    while (last?.success && last?.continuing && guard++ < 500) {
      last = await runBackupChunk(histId!, settings);
    }
  }
  return { ...last, history_id: histId };
}

/** Un lot de tables : lecture, envoi du fragment vers Drive, puis reprise. */
async function runBackupChunk(histId: string, settings: any) {
  const started = Date.now();
  try {
    await verifyDriveConnection();
    // 4.92.2 : dossier résolu, réparé et mémorisé avant toute écriture.
    let folderId = await resolveBackupFolder(settings);

    const { data: hist } = await (supabaseAdmin as any)
      .from("backup_history").select("summary").eq("id", histId).maybeSingle();

    let state: DbState | null = (hist?.summary?.state as DbState) ?? null;
    if (!state) {
      const extra = await discoverExtraTables(supabaseAdmin);
      state = {
        tables: [...EXPORTABLE_TABLES, ...extra].filter(Boolean) as string[],
        cursor: 0,
        stamp: new Date().toISOString().replace(/[:.]/g, "-"),
        parts: [],
        rows: 0,
        bytes: 0,
        skipped: [],
        failed: [],
      };
    }

    const dump: Record<string, any[]> = {};
    const rowsByTable: Record<string, number> = {};
    let lastProgressAt = 0;

    const flushProgress = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastProgressAt < PROGRESS_MIN_INTERVAL_MS) return;
      lastProgressAt = now;
      await updateProgress(histId, {
        phase: "Export des données",
        progress_percent: Math.min(90, 5 + Math.round((state!.cursor / Math.max(1, state!.tables.length)) * 85)),
        tables_done: state!.cursor,
        tables_total: state!.tables.length,
        rows_done: state!.rows,
      });
    };

    while (state.cursor < state.tables.length && Date.now() - started < DB_MAX_MS) {
      const batch = state.tables.slice(state.cursor, state.cursor + EXPORT_CONCURRENCY);
      await Promise.all(
        batch.map(async (t) => {
          const { rows, error } = await fetchAllRows(t);
          if (error) {
            if (isMissingTableError(error)) {
              state!.skipped.push(t);
              return;
            }
            state!.failed.push(t);
            console.error(`Backup export error on ${t}:`, error.message);
          }
          dump[t] = rows;
          rowsByTable[t] = rows.length;
          state!.rows += rows.length;
        }),
      );
      state.cursor += batch.length;
      await flushProgress();
    }

    const remaining = state.tables.length - state.cursor;
    const partIndex = state.parts.length + 1;
    const fileName =
      remaining === 0 && partIndex === 1 ? `backup_${state.stamp}.json` : `backup_${state.stamp}_part${partIndex}.json`;

    const jsonStr = JSON.stringify({
      exported_at: new Date().toISOString(),
      part: partIndex,
      complete: remaining === 0,
      summary: { rows_by_table: rowsByTable, tables_skipped: state.skipped, tables_failed: state.failed },
      data: dump,
    });
    const partBytes = new TextEncoder().encode(jsonStr).length;
    state.bytes += partBytes;

    await updateProgress(histId, { phase: "Envoi de la sauvegarde", progress_percent: Math.min(95, 90) });
    const up = await withFolderRepair(settings, async (fid) => {
      folderId = fid;
      return uploadToDrive(fid, fileName, jsonStr);
    });
    state.parts.push(fileName);

    const tablesExported = state.cursor - state.skipped.length;

    if (remaining > 0) {
      await updateProgress(histId, {
        status: "running",
        phase: `Export des données · ${remaining} table(s) restante(s)`,
        tables_done: state.cursor,
        tables_total: state.tables.length,
        rows_done: state.rows,
        size_bytes: state.bytes,
        file_name: fileName,
        drive_file_id: up.id,
        summary: { state },
      });
      return {
        success: true,
        continuing: true,
        history_id: histId,
        tables: tablesExported,
        tables_done: state.cursor,
        tables_total: state.tables.length,
        rows: state.rows,
        size_bytes: state.bytes,
        file_name: fileName,
      };
    }

    await updateProgress(histId, { phase: "Nettoyage des anciennes sauvegardes", progress_percent: 96 });
    const pruned = await pruneOld(folderId, settings.retention_count * Math.max(1, state.parts.length));

    const partial = state.failed.length > 0;
    const status = partial ? "partial" : "success";

    await (supabaseAdmin as any).from("backup_history").update({
      finished_at: new Date().toISOString(),
      status,
      size_bytes: state.bytes,
      file_name: state.parts[0],
      drive_file_id: up.id,
      drive_view_link: up.webViewLink,
      summary: {
        state,
        tables_exported: tablesExported,
        tables_skipped: state.skipped,
        tables_failed: state.failed,
        total_rows: state.rows,
        parts: state.parts,
      },
      error: partial ? `Tables en erreur : ${state.failed.join(", ")}` : null,
      phase: status === "success" ? "Terminée" : "Terminée partiellement",
      progress_percent: 100,
      tables_done: state.cursor,
      tables_total: state.tables.length,
      rows_done: state.rows,
      updated_at: new Date().toISOString(),
    }).eq("id", histId);

    await (supabaseAdmin as any).from("backup_settings").update({
      last_run_at: new Date().toISOString(), last_status: status, last_error: null,
    }).eq("id", settings.id);

    return {
      success: true,
      status,
      history_id: histId,
      file_name: state.parts[0],
      parts: state.parts,
      drive_file_id: up.id,
      view_link: up.webViewLink,
      size_bytes: state.bytes,
      pruned: pruned.deleted,
      tables: tablesExported,
      tables_done: state.cursor,
      tables_total: state.tables.length,
      rows: state.rows,
      tables_exported: tablesExported,
      tables_skipped: state.skipped,
      tables_failed: state.failed,
      total_rows: state.rows,
    };
  } catch (e: any) {
    const msg = e?.message || String(e);
    const code = e instanceof DriveError ? e.code : undefined;
    await (supabaseAdmin as any).from("backup_history").update({
      finished_at: new Date().toISOString(), status: "error", error: msg,
      phase: "Échec", updated_at: new Date().toISOString(),
    }).eq("id", histId);
    await (supabaseAdmin as any).from("backup_settings").update({
      last_run_at: new Date().toISOString(), last_status: "error", last_error: msg,
    }).eq("id", settings.id);
    return { success: false, history_id: histId, error: msg, ...(code ? { code } : {}) };
  }
}


/* --------------------------------------------------------------------- */
/* File durable : verrou global, lots repris côté serveur, annulation     */
/* --------------------------------------------------------------------- */

/** Durée du bail pris par le worker sur le travail en cours. */
const LEASE_SECONDS = 150;

async function rpc(fn: string, args: Record<string, unknown>): Promise<Record<string, any>> {
  const { data, error } = await (supabaseAdmin as any).rpc(fn, args);
  if (error) throw new Error(error.message);
  return (data ?? {}) as Record<string, any>;
}

/** Active la planification d'appoint (toutes les minutes) tant qu'un travail reste. */
async function ensureQueueTick(): Promise<boolean> {
  try {
    const { ensureCronJobs } = await import("@/lib/cron/cron.server");
    await ensureCronJobs();
  } catch {
    /* non bloquant : la planification est retentée juste après */
  }
  try {
    const res = await rpc("backup_queue_schedule", {});
    return res["ok"] === true;
  } catch {
    return false;
  }
}

/** Retire la planification d'appoint dès qu'il ne reste plus rien à traiter. */
async function releaseQueueTick(): Promise<void> {
  try {
    await rpc("backup_queue_unschedule", {});
  } catch {
    /* non bloquant */
  }
}

/** Un travail est-il déjà actif ? (utilisé par la sauvegarde planifiée) */
async function hasActiveBackupJob(): Promise<boolean> {
  const { data } = await (supabaseAdmin as any)
    .from("backup_jobs")
    .select("id")
    .in("status", ["queued", "running"])
    .limit(1);
  return Array.isArray(data) && data.length > 0;
}

/** Crée history + job de façon atomique, puis rend la main immédiatement. */
async function enqueueBackup(kind: "db" | "media", startedBy?: string | null) {
  const res = await rpc("backup_start_job", { _kind: kind, _started_by: startedBy ?? null });

  if (res["ok"] !== true) {
    if (res["code"] === "backup_already_running") {
      const label = res["kind"] === "media" ? "des photos et vidéos" : "de la base";
      return {
        success: false,
        code: "backup_already_running",
        error: `backup_already_running : une sauvegarde ${label} est déjà en cours. Attends la fin ou annule-la avant d'en lancer une autre.`,
        history_id: res["history_id"] ?? null,
        kind: res["kind"] ?? null,
        status: res["status"] ?? null,
      };
    }
    return { success: false, error: `Impossible de démarrer la sauvegarde (${res["code"] || "inconnu"})` };
  }

  const historyId = String(res["history_id"]);

  // 4.92.3 : la file publie tout de suite des compteurs exploitables, sinon le
  // panel reste bloqué sur « En attente 0 % » jusqu'au rechargement.
  try {
    if (kind === "db") {
      const extra = await discoverExtraTables(supabaseAdmin).catch(() => [] as string[]);
      const total = [...EXPORTABLE_TABLES, ...extra].filter(Boolean).length;
      await updateProgress(historyId, {
        phase: "En attente",
        progress_percent: 0,
        tables_done: 0,
        tables_total: total,
        rows_done: 0,
      });
    } else {
      const settings = await getOrCreateBackupSettings();
      const selected: string[] = Array.isArray(settings.media_buckets) ? settings.media_buckets : [];
      const media = await listAllMedia(selected).catch(() => [] as MediaFile[]);
      await updateProgress(historyId, {
        phase: "En attente (photos et vidéos)",
        progress_percent: 0,
        media_done: 0,
        media_total: media.length,
        media_pending: media.length,
      });
    }
  } catch {
    /* compteurs indicatifs : jamais bloquant */
  }

  const scheduled = await ensureQueueTick();
  if (!scheduled) {
    // Pas de reprise garantie : on annule proprement au lieu de répondre « lancée ».
    await rpc("backup_finish_job", {
      _job_id: res["job_id"],
      _lease_token: null,
      _status: "error",
      _error: "Planification indisponible",
    }).catch(() => undefined);
    await updateProgress(historyId, {
      status: "error",
      phase: "Échec",
      error: "La planification automatique est indisponible sur cette boutique.",
      finished_at: new Date().toISOString(),
    });
    return {
      success: false,
      code: "schedule_failed",
      error:
        "schedule_failed : la planification automatique n'a pas pu être activée, la sauvegarde ne pourrait pas se poursuivre. Republie l'application puis réessaie.",
      history_id: historyId,
    };
  }

  return { success: true, accepted: true, history_id: historyId, kind, status: "queued" };
}

/** Termine un travail annulé : les fichiers déjà produits sont conservés. */
async function finishCancelled(jobId: string, token: string | null, historyId: string) {
  await rpc("backup_finish_job", { _job_id: jobId, _lease_token: token, _status: "cancelled", _error: null }).catch(
    () => undefined,
  );
  await updateProgress(historyId, {
    status: "cancelled",
    phase: "Annulée",
    finished_at: new Date().toISOString(),
  });
  await releaseQueueTick();
  return {
    success: true,
    code: "backup_cancelled",
    cancelled: true,
    history_id: historyId,
    status: "cancelled",
  };
}

/**
 * Worker : prend le travail courant, traite UN lot borné, écrit le checkpoint
 * puis se reprogramme si nécessaire. Jamais de tâche détachée.
 */
export async function processBackupQueue(historyId?: string): Promise<Record<string, unknown>> {
  if (!driveConnected()) { await releaseQueueTick(); return MANAGED_BY_PANEL; }
  const claim = await rpc("backup_claim_job", {
    _lease_seconds: LEASE_SECONDS,
    _history_id: historyId ?? null,
  });

  if (claim["ok"] !== true) {
    if (historyId) {
      return {
        success: false,
        code: "backup_not_active",
        error: "backup_not_active : cette sauvegarde n'est pas (ou plus) le travail en cours.",
        history_id: historyId,
      };
    }
    await releaseQueueTick();
    return { success: true, idle: true };
  }

  const jobId = String(claim["job_id"]);
  const token = String(claim["lease_token"]);
  const histId = String(claim["history_id"]);
  const kind: "db" | "media" = claim["kind"] === "media" ? "media" : "db";

  if (claim["cancel_requested"] === true) return await finishCancelled(jobId, token, histId);

  try {
    const settings = await getOrCreateBackupSettings();
    const result = (kind === "media"
      ? await runMediaBackup(histId)
      : await runBackupChunk(histId, settings)) as Record<string, unknown>;

    const renew = await rpc("backup_renew_lease", {
      _job_id: jobId,
      _lease_token: token,
      _lease_seconds: LEASE_SECONDS,
    });
    if (renew["ok"] === true && renew["cancel_requested"] === true) {
      return await finishCancelled(jobId, token, histId);
    }
    if (renew["ok"] !== true) {
      return {
        success: false,
        code: "backup_lock_expired",
        error: "backup_lock_expired : le verrou de la sauvegarde a expiré ; le travail sera repris automatiquement.",
        history_id: histId,
      };
    }

    if (result["success"] === false) {
      await rpc("backup_finish_job", {
        _job_id: jobId,
        _lease_token: token,
        _status: "error",
        _error: String(result["error"] ?? ""),
      });
      await releaseQueueTick();
      return { ...result, history_id: histId, status: "error" };
    }

    if (result["continuing"]) {
      await rpc("backup_defer_job", { _job_id: jobId, _lease_token: token, _delay_seconds: 0 });
      await ensureQueueTick();
      return { ...result, history_id: histId, status: "running" };
    }

    await rpc("backup_finish_job", { _job_id: jobId, _lease_token: token, _status: "done", _error: null });
    await releaseQueueTick();
    return { ...result, history_id: histId, status: "done" };
  } catch (e: any) {
    const msg = e?.message || String(e);
    await rpc("backup_finish_job", {
      _job_id: jobId,
      _lease_token: token,
      _status: "error",
      _error: msg,
    }).catch(() => undefined);
    await releaseQueueTick();
    return {
      success: false,
      history_id: histId,
      error: msg,
      ...(e instanceof DriveError ? { code: e.code } : {}),
    };
  }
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

// Les démarrages manuels passent désormais par la file durable (enqueueBackup).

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

  // Démarrages : on crée history + job puis on rend la main tout de suite.
  const startedBy = typeof body?.userId === "string" ? body.userId : null;
  if (!driveConnected() && ["run-now", "run-media-now", "run-continue", "run-media-continue", "restore-media"].includes(action)) {
    await disableLocalBackupIfNoDrive();
    return MANAGED_BY_PANEL;
  }
  if (action === "run-now") return await enqueueBackup("db", startedBy);
  if (action === "run-media-now") return await enqueueBackup("media", startedBy);

  // Compatibilité anciens panels : un seul lot, sous le même verrou.
  if (action === "run-continue" || action === "run-media-continue") {
    const historyId = typeof body?.historyId === "string" ? body.historyId : "";
    if (!historyId) return { success: false, error: "historyId required" };
    return await processBackupQueue(historyId);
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

  if (action === "restore-media") {
    const limit = Number.isFinite(body?.limit) ? Math.max(1, Math.min(200, Math.trunc(body.limit))) : 60;
    return await restoreMedia(limit);
  }

  if (action === "delete-history") {
    if (!body?.historyId) return { success: false, error: "historyId required" };
    await (supabaseAdmin as any).from("backup_history").delete().eq("id", body.historyId);
    return { success: true };
  }

  return { success: false, error: "Action inconnue" };
}
