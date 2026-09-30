import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EXPORTABLE_TABLES = [
  "site_settings","categories","subcategories","farms","products","product_categories",
  "product_subcategories","product_variants","shipping_methods","category_shipping_methods",
  "faq_items","app_users","orders","order_items","order_shipping_fields","cart_items",
  "coupons","coupon_uses","invoices","session_tokens","support_tickets","ticket_messages",
  "product_reviews","bitcoin_wallet","telegram_config","telegram_welcome",
  "telegram_groups","telegram_interactions","telegram_captcha","plugins","plugin_api_keys",
  "plugin_webhooks","plugin_webhook_logs","rate_limits","social_links",
];



const importOrder = [
  "site_settings","categories","subcategories","farms","shipping_methods",
  "category_shipping_methods","products","product_categories","product_subcategories",
  "product_variants","faq_items","app_users","session_tokens","cart_items","orders",
  "order_items","order_shipping_fields","coupons","coupon_uses","invoices",
  "support_tickets","ticket_messages","product_reviews","bitcoin_wallet",
  "telegram_config","telegram_welcome","telegram_groups","telegram_interactions",
  "telegram_captcha","plugins","plugin_api_keys","plugin_webhooks","plugin_webhook_logs",
  "rate_limits","social_links",
];

async function hashTokenSHA256(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function verifyAdmin(supabase: any, token: string) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: sessions } = await supabase
    .from("session_tokens").select("user_id")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)]).gt("expires_at", new Date().toISOString()).limit(1);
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
    if (!rows || rows.length === 0) { results[table] = { deleted: 0, inserted: 0 }; continue; }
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


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { action, token, data } = await req.json();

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