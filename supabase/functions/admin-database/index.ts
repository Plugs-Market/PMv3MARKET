import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EXPORTABLE_TABLES = [
  "site_settings","categories","subcategories","farms","products","product_categories",
  "product_subcategories","product_variants","shipping_methods","category_shipping_methods",
  "faq_items","app_users","orders","order_items","order_shipping_fields","cart_items",
  "coupons","coupon_uses","invoices","session_tokens","support_tickets","ticket_messages",
  "product_reviews","bitcoin_wallet","btcpay_config","telegram_config","telegram_welcome",
  "telegram_groups","telegram_interactions","telegram_captcha","plugins","plugin_api_keys",
  "plugin_webhooks","plugin_webhook_logs","rate_limits","social_links",
];

const STORAGE_BUCKETS = ["product-images", "telegram-images", "site-banners", "ticket-attachments"];

const importOrder = [
  "site_settings","categories","subcategories","farms","shipping_methods",
  "category_shipping_methods","products","product_categories","product_subcategories",
  "product_variants","faq_items","app_users","session_tokens","cart_items","orders",
  "order_items","order_shipping_fields","coupons","coupon_uses","invoices",
  "support_tickets","ticket_messages","product_reviews","bitcoin_wallet","btcpay_config",
  "telegram_config","telegram_welcome","telegram_groups","telegram_interactions",
  "telegram_captcha","plugins","plugin_api_keys","plugin_webhooks","plugin_webhook_logs",
  "rate_limits","social_links",
];

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyAdmin(supabase: any, token: string) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: sessions } = await supabase
    .from("session_tokens").select("user_id")
    .eq("token_hash", tokenHash).gt("expires_at", new Date().toISOString()).limit(1);
  if (!sessions?.length) return null;
  const { data: user } = await supabase
    .from("app_users").select("grade").eq("id", sessions[0].user_id).single();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

async function handleExportDB(supabase: any) {
  const dump: Record<string, any[]> = {};
  for (const table of EXPORTABLE_TABLES) {
    const { data: rows, error } = await supabase.from(table).select("*");
    if (error) { console.error(`Export error on ${table}:`, error.message); dump[table] = []; }
    else { dump[table] = rows || []; }
  }
  return { success: true, data: dump, exported_at: new Date().toISOString() };
}

async function handleImportDB(supabase: any, data: any) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { success: false, error: "Données invalides", status: 400 };
  }
  const results: Record<string, { deleted: number; inserted: number; error?: string }> = {};
  for (const table of [...importOrder].reverse()) {
    if (!data[table]) continue;
    const { error } = await supabase.from(table).delete().neq("id", "00000000-0000-0000-0000-000000000000");
    if (error) {
      const { error: err2 } = await supabase.from(table).delete().gte("id", 0);
      if (err2) console.error(`Delete error on ${table}:`, err2.message);
    }
  }
  for (const table of importOrder) {
    const rows = data[table];
    if (!rows || !Array.isArray(rows) || rows.length === 0) { results[table] = { deleted: 0, inserted: 0 }; continue; }
    let inserted = 0; let errMsg: string | undefined;
    for (let i = 0; i < rows.length; i += 500) {
      const batch = rows.slice(i, i + 500);
      const { error } = await supabase.from(table).insert(batch);
      if (error) { console.error(`Insert error on ${table}:`, error.message); errMsg = error.message; }
      else { inserted += batch.length; }
    }
    results[table] = { deleted: rows.length, inserted, error: errMsg };
  }
  return { success: true, results };
}

async function handleExportStorage(supabase: any) {
  const storageData: Record<string, Array<{ path: string; base64: string; contentType: string }>> = {};
  
  for (const bucket of STORAGE_BUCKETS) {
    storageData[bucket] = [];
    const { data: files, error } = await supabase.storage.from(bucket).list("", { limit: 1000 });
    if (error || !files) { console.error(`Storage list error on ${bucket}:`, error?.message); continue; }

    const allFiles: string[] = [];
    const toProcess = files.map((f: any) => ({ ...f, prefix: "" }));
    
    while (toProcess.length > 0) {
      const item = toProcess.pop()!;
      const fullPath = item.prefix ? `${item.prefix}/${item.name}` : item.name;
      
      if (item.id === null) {
        const { data: subFiles } = await supabase.storage.from(bucket).list(fullPath, { limit: 1000 });
        if (subFiles) {
          for (const sf of subFiles) toProcess.push({ ...sf, prefix: fullPath });
        }
      } else {
        allFiles.push(fullPath);
      }
    }

    for (const filePath of allFiles) {
      try {
        const { data: blob, error: dlErr } = await supabase.storage.from(bucket).download(filePath);
        if (dlErr || !blob) { console.error(`Download error ${bucket}/${filePath}:`, dlErr?.message); continue; }
        
        const arrayBuffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const base64 = btoa(binary);
        
        storageData[bucket].push({
          path: filePath,
          base64,
          contentType: blob.type || "application/octet-stream",
        });
      } catch (e) {
        console.error(`Error processing ${bucket}/${filePath}:`, e.message);
      }
    }
  }

  return { success: true, storage: storageData, exported_at: new Date().toISOString() };
}

async function handleImportStorage(supabase: any, storage: any) {
  if (!storage || typeof storage !== "object") {
    return { success: false, error: "Données storage invalides", status: 400 };
  }

  const results: Record<string, { uploaded: number; errors: number }> = {};

  for (const bucket of STORAGE_BUCKETS) {
    const files = storage[bucket];
    results[bucket] = { uploaded: 0, errors: 0 };
    if (!files || !Array.isArray(files) || files.length === 0) continue;

    const { data: existing } = await supabase.storage.from(bucket).list("", { limit: 1000 });
    if (existing?.length) {
      const paths = existing.filter((f: any) => f.id !== null).map((f: any) => f.name);
      if (paths.length > 0) await supabase.storage.from(bucket).remove(paths);
      
      const folders = existing.filter((f: any) => f.id === null);
      for (const folder of folders) {
        const { data: subFiles } = await supabase.storage.from(bucket).list(folder.name, { limit: 1000 });
        if (subFiles?.length) {
          const subPaths = subFiles.map((f: any) => `${folder.name}/${f.name}`);
          await supabase.storage.from(bucket).remove(subPaths);
        }
      }
    }

    for (const file of files) {
      try {
        const binary = atob(file.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: file.contentType });

        const { error: upErr } = await supabase.storage.from(bucket).upload(file.path, blob, {
          contentType: file.contentType,
          upsert: true,
        });

        if (upErr) { console.error(`Upload error ${bucket}/${file.path}:`, upErr.message); results[bucket].errors++; }
        else { results[bucket].uploaded++; }
      } catch (e) {
        console.error(`Error importing ${bucket}/${file.path}:`, e.message);
        results[bucket].errors++;
      }
    }
  }

  return { success: true, results };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { action, token, data, storage } = await req.json();

    const admin = await verifyAdmin(supabase, token);
    if (!admin) {
      return new Response(JSON.stringify({ success: false, error: "Non autorisé" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 401,
      });
    }

    let result: any;

    switch (action) {
      case "export":
        result = await handleExportDB(supabase);
        break;
      case "import":
        result = await handleImportDB(supabase, data);
        if (result.status) {
          return new Response(JSON.stringify(result), {
            headers: { ...corsHeaders, "Content-Type": "application/json" }, status: result.status,
          });
        }
        break;
      case "export_storage":
        result = await handleExportStorage(supabase);
        break;
      case "import_storage":
        result = await handleImportStorage(supabase, storage);
        if (result.status) {
          return new Response(JSON.stringify(result), {
            headers: { ...corsHeaders, "Content-Type": "application/json" }, status: result.status,
          });
        }
        break;
      default:
        return new Response(JSON.stringify({ success: false, error: "Action inconnue" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400,
        });
    }

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: e.message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500,
    });
  }
});