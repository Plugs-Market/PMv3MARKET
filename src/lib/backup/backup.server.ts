/**
 * Sauvegardes automatiques Google Drive (portage des edge functions
 * `admin-backup` et `backup-run`).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

const GATEWAY_BASE = "https://connector-gateway.lovable.dev/google_drive";

const EXPORTABLE_TABLES = [
  "site_settings", "categories", "subcategories", "farms", "products", "product_categories",
  "product_subcategories", "product_variants", "shipping_methods", "category_shipping_methods",
  "faq_items", "app_users", "orders", "order_items", "order_shipping_fields", "cart_items",
  "coupons", "coupon_uses", "invoices", "session_tokens", "support_tickets", "ticket_messages",
  "product_reviews", "bitcoin_wallet", "telegram_config", "telegram_welcome",
  "telegram_groups", "telegram_interactions", "telegram_captcha", "plugins", "plugin_api_keys",
  "plugin_webhooks", "plugin_webhook_logs", "rate_limits", "social_links", "backup_settings", "backup_history",
];

function driveHeaders(extra: Record<string, string> = {}) {
  return {
    Authorization: `Bearer ${process.env["LOVABLE_API_KEY"] || ""}`,
    "X-Connection-Api-Key": process.env["GOOGLE_DRIVE_API_KEY"] || "",
    ...extra,
  };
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
  if (!create.ok) throw new Error(`Drive folder create failed: ${create.status} ${await create.text()}`);
  const cj: any = await create.json();
  return cj.id;
}

async function exportDb() {
  const dump: Record<string, any[]> = {};
  for (const t of EXPORTABLE_TABLES) {
    const { data, error } = await (supabaseAdmin as any).from(t).select("*");
    dump[t] = error ? [] : (data || []);
  }
  return dump;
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
  if (!r.ok) throw new Error(`Drive upload failed: ${r.status} ${await r.text()}`);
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
export async function runBackup(trigger: "auto" | "manual" = "manual", force = false) {
  const { data: settings } = await (supabaseAdmin as any)
    .from("backup_settings").select("*").limit(1).single();
  if (!settings) return { success: false, error: "no settings" };

  if (trigger === "auto") {
    if (!settings.enabled) return { success: true, skipped: "disabled" };
    if (!force && settings.last_run_at) {
      const elapsed = (Date.now() - new Date(settings.last_run_at).getTime()) / 3600000;
      if (elapsed < settings.frequency_hours - 0.05) {
        return { success: true, skipped: "interval", elapsed_h: elapsed.toFixed(2) };
      }
    }
  }

  const { data: histRow } = await (supabaseAdmin as any)
    .from("backup_history").insert({ trigger, status: "running" }).select("id").single();
  const histId = histRow?.id;

  try {
    const folderId = await ensureFolder(
      settings.drive_folder_name || "PlugsMarket Backups",
      settings.drive_folder_id,
    );
    if (folderId !== settings.drive_folder_id) {
      await (supabaseAdmin as any).from("backup_settings").update({ drive_folder_id: folderId }).eq("id", settings.id);
    }

    const dump = await exportDb();
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fileName = `backup_${stamp}.json`;
    const jsonStr = JSON.stringify({ exported_at: new Date().toISOString(), data: dump });
    const sizeBytes = new TextEncoder().encode(jsonStr).length;

    const up = await uploadToDrive(folderId, fileName, jsonStr);
    const pruned = await pruneOld(folderId, settings.retention_count);

    await (supabaseAdmin as any).from("backup_history").update({
      finished_at: new Date().toISOString(),
      status: "success",
      size_bytes: sizeBytes,
      file_name: fileName,
      drive_file_id: up.id,
      drive_view_link: up.webViewLink,
    }).eq("id", histId);

    await (supabaseAdmin as any).from("backup_settings").update({
      last_run_at: new Date().toISOString(), last_status: "success", last_error: null,
    }).eq("id", settings.id);

    return {
      success: true, file_name: fileName, drive_file_id: up.id,
      view_link: up.webViewLink, size_bytes: sizeBytes, pruned: pruned.deleted,
    };
  } catch (e: any) {
    const msg = e?.message || String(e);
    await (supabaseAdmin as any).from("backup_history").update({
      finished_at: new Date().toISOString(), status: "error", error: msg,
    }).eq("id", histId);
    await (supabaseAdmin as any).from("backup_settings").update({
      last_run_at: new Date().toISOString(), last_status: "error", last_error: msg,
    }).eq("id", settings.id);
    return { success: false, error: msg };
  }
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

/** Même routeur, sans authentification : réservé aux appelants déjà vérifiés (pont signé). */
export async function runBackupAction(body: Record<string, any>) {
  const action = body?.action;



  if (action === "get") {
    const { data: s } = await (supabaseAdmin as any).from("backup_settings").select("*").limit(1).single();
    const { data: h } = await (supabaseAdmin as any)
      .from("backup_history").select("*").order("started_at", { ascending: false }).limit(50);
    return { success: true, settings: s, history: h || [] };
  }

  if (action === "update") {
    const settings = body?.settings || {};
    const patch: Record<string, any> = {};
    if (typeof settings.enabled === "boolean") patch.enabled = settings.enabled;
    if (Number.isInteger(settings.frequency_hours) && settings.frequency_hours >= 1 && settings.frequency_hours <= 720) {
      patch.frequency_hours = settings.frequency_hours;
    }
    if (Number.isInteger(settings.retention_count) && settings.retention_count >= 1 && settings.retention_count <= 365) {
      patch.retention_count = settings.retention_count;
    }
    if (typeof settings.drive_folder_name === "string" && settings.drive_folder_name.trim()) {
      patch.drive_folder_name = settings.drive_folder_name.trim().slice(0, 200);
    }
    const { data: cur } = await (supabaseAdmin as any).from("backup_settings").select("id").limit(1).single();
    if (!cur) return { success: false, error: "no settings" };
    await (supabaseAdmin as any).from("backup_settings").update(patch).eq("id", cur.id);
    // Auto-déploiement de la tâche planifiée (créée/recréée après un remix).
    try {
      const { ensureCronJobs } = await import("@/lib/cron/cron.server");
      await ensureCronJobs();
    } catch {
      /* non bloquant : la sauvegarde manuelle reste disponible */
    }
    return { success: true };
  }

  if (action === "run-now") return await runBackup("manual", true);

  if (action === "delete-history") {
    if (!body?.historyId) return { success: false, error: "historyId required" };
    await (supabaseAdmin as any).from("backup_history").delete().eq("id", body.historyId);
    return { success: true };
  }

  return { success: false, error: "Action inconnue" };
}
