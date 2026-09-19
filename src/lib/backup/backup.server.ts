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


async function ensureFolder(name: string, existingId: string | null): Promise<string> {
  if (existingId) {
    const r = await fetch(`${GATEWAY_BASE}/drive/v3/files/${existingId}?fields=id,trashed`, {
      headers: driveHeaders(),
    });
    if (r.ok) {
      const j: any = await r.json();
      if (!j.trashed) return existingId;
    }
  }
  const create = await fetch(`${GATEWAY_BASE}/drive/v3/files?fields=id`, {
    method: "POST",
    headers: driveHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!create.ok) throw driveErrorFromResponse(create.status, await create.text());
  const cj: any = await create.json();
  return cj.id;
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
  const { data, error } = await (supabaseAdmin as any).storage
    .from(bucket)
    .list(prefix, { limit: 1000, sortBy: { column: "name", order: "asc" } });
  if (error || !data) return out;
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
    const folderId = await ensureFolder(
      settings.drive_folder_name || "PlugsMarket Backups",
      settings.drive_folder_id,
    );
    if (folderId !== settings.drive_folder_id) {
      await (supabaseAdmin as any).from("backup_settings").update({ drive_folder_id: folderId }).eq("id", settings.id);
    }

    const selected: string[] = Array.isArray(settings.media_buckets) ? settings.media_buckets : [];
    await updateProgress(historyId, { phase: "Inventaire des fichiers", progress_percent: 3 });
    const media = await listAllMedia(selected);
    const index = await loadMediaIndex(selected);

    const mediaRoot = await ensureChildFolder(folderId, MEDIA_FOLDER);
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

  for (const folder of folders) {
    const bucket = folder.name;
    if (selected.length && !selected.includes(bucket)) continue;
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

  return { success: true, restored, pending, errors };
}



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
  const settings = await getOrCreateBackupSettings();

  if (trigger === "auto") {
    if (!settings.enabled) return { success: true, skipped: "disabled" };
    if (!force && settings.last_run_at) {
      const elapsed = (Date.now() - new Date(settings.last_run_at).getTime()) / 3600000;
      if (elapsed < settings.frequency_hours - 0.05) {
        return { success: true, skipped: "interval", elapsed_h: elapsed.toFixed(2) };
      }
    }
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
    const folderId = await ensureFolder(settings.drive_folder_name || "Backups PMv2", settings.drive_folder_id);
    if (folderId !== settings.drive_folder_id) {
      await (supabaseAdmin as any).from("backup_settings").update({ drive_folder_id: folderId }).eq("id", settings.id);
      settings.drive_folder_id = folderId;
    }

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
    const up = await uploadToDrive(folderId, fileName, jsonStr);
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


async function launchManualBackup() {
  await closeStaleRuns();
  const { data: histRow, error } = await (supabaseAdmin as any)
    .from("backup_history")
    .insert({
      trigger: "manual",
      kind: "db",
      status: "running",
      phase: "Démarrage de la sauvegarde",
      progress_percent: 1,
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !histRow?.id) return { success: false, error: error?.message || "Impossible de démarrer" };
  // On attend réellement le premier lot : une tâche de fond serait tuée dès la réponse.
  const result = (await runBackup("manual", true, histRow.id)) as Record<string, unknown>;
  return { ...result, history_id: histRow.id };
}

/** Lot suivant d'une sauvegarde de base déjà démarrée. */
async function continueManualBackup(historyId: string) {
  const settings = await getOrCreateBackupSettings();
  const result = (await runBackupChunk(historyId, settings)) as Record<string, unknown>;
  return { ...result, history_id: historyId };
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

/** Démarre la sauvegarde manuelle des photos et vidéos. */
async function launchMediaBackup() {
  await closeStaleRuns();
  const { data: histRow, error } = await (supabaseAdmin as any)
    .from("backup_history")
    .insert({
      trigger: "manual",
      kind: "media",
      status: "running",
      phase: "Démarrage de la sauvegarde des médias",
      progress_percent: 1,
      media_done: 0,
      size_bytes: 0,
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !histRow?.id) return { success: false, error: error?.message || "Impossible de démarrer" };
  // Premier lot exécuté dans cette requête ; l'appelant enchaîne les suivants.
  const result = (await runMediaBackup(histRow.id)) as Record<string, unknown>;
  return { ...result, history_id: histRow.id };
}

/**
 * Colonnes et tables introduites par les versions récentes des sauvegardes.
 * Sur un remix dont la base n'a jamais reçu la migration, leur absence
 * provoquait une erreur PostgREST brute ; on la rend lisible.
 */
const BACKUP_SCHEMA_REQUIREMENTS: { table: string; column: string }[] = [
  { table: "backup_settings", column: "media_buckets" },
  { table: "backup_settings", column: "last_media_run_at" },
  { table: "backup_history", column: "kind" },
  { table: "backup_media_index", column: "bucket" },
];

/** Auto-diagnostic : liste les éléments de schéma manquants. Aucune écriture. */
export async function checkBackupSchema(): Promise<{ ok: boolean; missing: string[] }> {
  const missing: string[] = [];
  for (const req of BACKUP_SCHEMA_REQUIREMENTS) {
    const { error } = await (supabaseAdmin as any)
      .from(req.table)
      .select(req.column)
      .limit(1);
    if (error) missing.push(req.table === "backup_media_index" ? "backup_media_index" : `${req.table}.${req.column}`);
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

  if (action === "run-now") return await launchManualBackup();

  // Lot suivant d'une sauvegarde de base déjà démarrée.
  if (action === "run-continue") {
    const historyId = typeof body?.historyId === "string" ? body.historyId : "";
    if (!historyId) return { success: false, error: "historyId required" };
    return await continueManualBackup(historyId);
  }

  if (action === "run-media-now") return await launchMediaBackup();

  // Lot suivant d'une sauvegarde de médias déjà démarrée.
  if (action === "run-media-continue") {
    const historyId = typeof body?.historyId === "string" ? body.historyId : "";
    if (!historyId) return { success: false, error: "historyId required" };
    const result = (await runMediaBackup(historyId)) as Record<string, unknown>;
    return { ...result, history_id: historyId };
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
