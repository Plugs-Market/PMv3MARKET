// Edge function: backup-run
// Exporte la base et upload vers Google Drive. Triggerable par cron (auto)
// ou par admin (manual via admin-backup).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const GATEWAY_BASE = "https://connector-gateway.lovable.dev/google_drive";

const EXPORTABLE_TABLES = [
  "site_settings","categories","subcategories","farms","products","product_categories",
  "product_subcategories","product_variants","shipping_methods","category_shipping_methods",
  "faq_items","app_users","orders","order_items","order_shipping_fields","cart_items",
  "coupons","coupon_uses","invoices","session_tokens","support_tickets","ticket_messages",
  "product_reviews","bitcoin_wallet","telegram_config","telegram_welcome",
  "telegram_groups","telegram_interactions","telegram_captcha","plugins","plugin_api_keys",
  "plugin_webhooks","plugin_webhook_logs","rate_limits","social_links","backup_settings","backup_history",
];

function driveHeaders(extra: Record<string, string> = {}) {
  return {
    Authorization: `Bearer ${Deno.env.get("LOVABLE_API_KEY")}`,
    "X-Connection-Api-Key": Deno.env.get("GOOGLE_DRIVE_API_KEY")!,
    ...extra,
  };
}

async function ensureFolder(name: string, existingId: string | null): Promise<string> {
  // Vérifie que le dossier existe encore
  if (existingId) {
    const r = await fetch(`${GATEWAY_BASE}/drive/v3/files/${existingId}?fields=id,trashed`, {
      headers: driveHeaders(),
    });
    if (r.ok) {
      const j = await r.json();
      if (!j.trashed) return existingId;
    }
  }
  // Crée un nouveau dossier
  const create = await fetch(`${GATEWAY_BASE}/drive/v3/files?fields=id`, {
    method: "POST",
    headers: driveHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!create.ok) throw new Error(`Drive folder create failed: ${create.status} ${await create.text()}`);
  const cj = await create.json();
  return cj.id;
}

async function exportDb(supabase: any) {
  const dump: Record<string, any[]> = {};
  for (const t of EXPORTABLE_TABLES) {
    const { data, error } = await supabase.from(t).select("*");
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
    {
      method: "POST",
      headers: driveHeaders({ "Content-Type": `multipart/related; boundary=${boundary}` }),
      body,
    },
  );
  if (!r.ok) throw new Error(`Drive upload failed: ${r.status} ${await r.text()}`);
  return await r.json();
}

async function pruneOld(folderId: string, retention: number) {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and mimeType='application/json'`);
  const r = await fetch(
    `${GATEWAY_BASE}/drive/v3/files?q=${q}&orderBy=createdTime desc&pageSize=200&fields=files(id,name,createdTime)`,
    { headers: driveHeaders() },
  );
  if (!r.ok) return { deleted: 0 };
  const j = await r.json();
  const old = (j.files || []).slice(retention);
  let deleted = 0;
  for (const f of old) {
    const d = await fetch(`${GATEWAY_BASE}/drive/v3/files/${f.id}`, {
      method: "DELETE",
      headers: driveHeaders(),
    });
    if (d.ok) deleted++;
  }
  return { deleted };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let trigger: "auto" | "manual" = "auto";
  let force = false;
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.trigger === "manual") trigger = "manual";
    if (body?.force) force = true;
  } catch (_) {}

  // Charger les settings
  const { data: settings } = await supabase.from("backup_settings").select("*").limit(1).single();

  // Auth: service_role Bearer (manual) ou x-cron-secret == settings.cron_secret (auto)
  const auth = req.headers.get("authorization") || "";
  const cronSecret = req.headers.get("x-cron-secret") || "";
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const okAuth = auth === `Bearer ${svc}` || (settings && cronSecret && cronSecret === settings.cron_secret);
  if (!okAuth) {
    return new Response(JSON.stringify({ success: false, error: "unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (!settings) {
    return new Response(JSON.stringify({ success: false, error: "no settings" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Si auto: vérifier enabled + intervalle
  if (trigger === "auto") {
    if (!settings.enabled) {
      return new Response(JSON.stringify({ success: true, skipped: "disabled" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!force && settings.last_run_at) {
      const elapsed = (Date.now() - new Date(settings.last_run_at).getTime()) / 3600000;
      if (elapsed < settings.frequency_hours - 0.05) {
        return new Response(
          JSON.stringify({ success: true, skipped: "interval", elapsed_h: elapsed.toFixed(2) }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }
  }

  // Créer entrée historique
  const { data: histRow } = await supabase
    .from("backup_history")
    .insert({ trigger, status: "running" })
    .select("id")
    .single();
  const histId = histRow?.id;

  try {
    // 1) Assurer le dossier
    const folderId = await ensureFolder(
      settings.drive_folder_name || "PlugsMarket Backups",
      settings.drive_folder_id,
    );
    if (folderId !== settings.drive_folder_id) {
      await supabase.from("backup_settings").update({ drive_folder_id: folderId }).eq("id", settings.id);
    }

    // 2) Export DB
    const dump = await exportDb(supabase);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fileName = `backup_${stamp}.json`;
    const jsonStr = JSON.stringify({ exported_at: new Date().toISOString(), data: dump });
    const sizeBytes = new TextEncoder().encode(jsonStr).length;

    // 3) Upload
    const up = await uploadToDrive(folderId, fileName, jsonStr);

    // 4) Prune
    const pruned = await pruneOld(folderId, settings.retention_count);

    // 5) Update history + settings
    await supabase.from("backup_history").update({
      finished_at: new Date().toISOString(),
      status: "success",
      size_bytes: sizeBytes,
      file_name: fileName,
      drive_file_id: up.id,
      drive_view_link: up.webViewLink,
    }).eq("id", histId);

    await supabase.from("backup_settings").update({
      last_run_at: new Date().toISOString(),
      last_status: "success",
      last_error: null,
    }).eq("id", settings.id);

    return new Response(
      JSON.stringify({
        success: true, file_name: fileName, drive_file_id: up.id,
        view_link: up.webViewLink, size_bytes: sizeBytes, pruned: pruned.deleted,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e: any) {
    const msg = e?.message || String(e);
    await supabase.from("backup_history").update({
      finished_at: new Date().toISOString(), status: "error", error: msg,
    }).eq("id", histId);
    await supabase.from("backup_settings").update({
      last_run_at: new Date().toISOString(), last_status: "error", last_error: msg,
    }).eq("id", settings.id);
    return new Response(JSON.stringify({ success: false, error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
