/**
 * Synchronisation automatique des factures BTCPay (v2 PAY) encore en attente.
 *
 * Appelé toutes les 2 minutes par pg_cron sur /api/public/auto-confirm-invoices :
 * relit l'état des factures ouvertes chez BTCPay et crédite celles qui sont réglées.
 */
import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
    status,
  });
}

export async function handleAutoConfirmInvoices(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient<any>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
    );
    // Seules les tâches planifiées (secret privé propre à la boutique) peuvent lancer la vérification.
    const provided = req.headers.get("x-cron-secret") || "";
    const { data: cfg } = await supabase.from("app_cron_config").select("cron_secret").eq("id", 1).maybeSingle();
    const expected = cfg?.cron_secret ? String(cfg.cron_secret) : "";
    if (!provided || !expected || provided !== expected) {
      return jsonRes({ success: false, error: "Unauthorized" }, 401);
    }
    const m = await import("@/lib/btcpay/btcpay.server");
    const report = (await m.loadConfig())
      ? [{ currency: "btcpay", ...(await m.syncPendingInvoices(10)) }]
      : [{ currency: "btcpay", skipped: true }];
    return jsonRes({ success: true, report });
  } catch (e) {
    return jsonRes({ success: false, error: (e as Error).message }, 500);
  }
}
