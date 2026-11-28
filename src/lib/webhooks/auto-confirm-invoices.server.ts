/**
 * Scanner de confirmation automatique des factures crypto (BTC / LTC / ETH / TON).
 *
 * Appelé toutes les 2 minutes par pg_cron sur /api/public/auto-confirm-invoices.
 * Il reprend toutes les factures des 72 dernières heures encore non confirmées
 * (pending / detected / expired / cancelled), interroge l'explorateur adéquat
 * et déclenche la RPC de confirmation dès qu'une transaction a >= 1 confirmation.
 */
import { createClient } from "@supabase/supabase-js";
import { triggerBitrefillFulfill, triggerKinguinFulfill } from "@/lib/webhooks/fulfill-triggers.server";
import { autoForwardPaidOrder } from "@/lib/server/reseller-forward.server";
import { tonFindPayment } from "@/lib/wallet/ton-common.server";
import { esploraJson, esploraTip, ethGetBalances } from "@/lib/wallet/chain-read.server";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

const OPEN_STATUSES = ["pending", "detected", "expired", "cancelled"];
const WINDOW_MS = 72 * 60 * 60 * 1000;

type Currency = "btc" | "ltc" | "eth" | "ton";

const CONFIG: Record<Currency, { table: string; rpc: string; amount: string; address: string }> = {
  btc: { table: "invoices", rpc: "confirm_btc_invoice", amount: "btc_amount", address: "btc_address" },
  ltc: { table: "ltc_invoices", rpc: "confirm_ltc_invoice", amount: "ltc_amount", address: "ltc_address" },
  eth: { table: "eth_invoices", rpc: "confirm_eth_invoice", amount: "eth_amount", address: "eth_address" },
  ton: { table: "ton_invoices", rpc: "confirm_ton_invoice", amount: "ton_amount", address: "ton_address" },
};

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
    status,
  });
}

async function safeJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function tipHeight(base: string): Promise<number> {
  try {
    const res = await fetch(`${base}/blocks/tip/height`);
    if (!res.ok) return 0;
    return parseInt(await res.text(), 10) || 0;
  } catch {
    return 0;
  }
}

/** Explorateurs compatibles esplora (blockstream / litecoinspace). */
async function scanEsplora(
  base: string,
  address: string,
  expectedAmount: number,
  tip: number,
): Promise<{ txid: string; confirmations: number; received: number } | null> {
  const txs = await esploraJson(base as "btc" | "ltc", `/address/${address}/txs`);
  if (!Array.isArray(txs)) return null;
  const expectedSats = Math.round(expectedAmount * 1e8);
  const tolerance = expectedSats * 0.01; // 4.101.0 : ≥ 99 % du montant

  for (const tx of txs) {
    let received = 0;
    for (const vout of tx.vout || []) {
      if (vout.scriptpubkey_address === address) received += vout.value || 0;
    }
    if (received < expectedSats - tolerance) continue;
    const confirmed = tx.status?.confirmed || false;
    const blockHeight = tx.status?.block_height || 0;
    const confirmations = confirmed && tip > 0 ? tip - blockHeight + 1 : 0;
    return { txid: tx.txid, confirmations, received: received / 1e8 };
  }
  return null;
}

/** Blockscout (Ethereum). */
async function scanEth(
  address: string,
  expectedAmount: number,
): Promise<{ txid: string; confirmations: number; received: number } | null> {
  const data = await safeJson(`https://eth.blockscout.com/api/v2/addresses/${address}/transactions?filter=to`);
  const items = Array.isArray(data?.items) ? data.items : null;
  if (!items) {
    // 4.101.0 — explorateur indisponible : repli sur le solde RPC de l'adresse.
    const { balances } = await ethGetBalances([address]);
    const wei = balances.get(address);
    if (wei == null) return null;
    const eth = Number(wei) / 1e18;
    return eth >= expectedAmount * 0.99 ? { txid: `balance:${address.toLowerCase()}`, confirmations: 1, received: eth } : null;
  }
  const tolerance = expectedAmount * 0.01; // 4.101.0 : ≥ 99 % du montant

  for (const tx of items) {
    if (String(tx.to?.hash || "").toLowerCase() !== address.toLowerCase()) continue;
    const valueEth = Number(tx.value || 0) / 1e18;
    if (valueEth < expectedAmount - tolerance) continue;
    const confirmations = Number(tx.confirmations || 0) || (tx.status === "ok" ? 1 : 0);
    return { txid: tx.hash, confirmations, received: valueEth };
  }
  return null;
}

async function processCurrency(supabase: any, currency: Currency) {
  const cfg = CONFIG[currency];
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const { data: invoices } = await supabase
    .from(cfg.table)
    .select(
      `id, amount_eur, ${cfg.amount}, ${cfg.address}, status, txid, confirmations, pending_order_id, created_at${currency === "ton" ? ", memo" : ""}`,
    )
    .in("status", OPEN_STATUSES)
    .gte("created_at", since)
    .limit(200);

  const list: any[] = invoices || [];
  const results: any[] = [];
  const base = currency === "btc" ? "btc" : "ltc";
  const tip = currency === "eth" || currency === "ton" ? 0 : await esploraTip(base);

  for (const inv of list) {
    const address = inv[cfg.address];
    const expected = parseFloat(inv[cfg.amount]);
    if (inv.status !== "pending" && inv.status !== "detected" && Date.now() - new Date(inv.created_at).getTime() > 48 * 3600 * 1000) continue;
    if (!address || !expected) continue;

    let found: { txid: string; confirmations: number; received: number } | null;
    if (currency === "ton") {
      const hit = inv.memo ? await tonFindPayment(address, inv.memo, expected) : null;
      found = hit ? { txid: hit.hash, confirmations: hit.confirmations, received: hit.received } : null;
    } else if (currency === "eth") {
      found = await scanEth(address, expected);
    } else {
      found = await scanEsplora(base, address, expected, tip);
    }
    if (!found) continue;

    if (found.confirmations < 1) {
      if (inv.status !== "detected" || inv.txid !== found.txid) {
        await supabase
          .from(cfg.table)
          .update({ status: "detected", txid: found.txid, confirmations: found.confirmations })
          .eq("id", inv.id);
      }
      results.push({ id: inv.id, status: "detected" });
      continue;
    }

    const eurAmount = Number(inv.amount_eur);
    const { data: rpcRes, error: rpcErr } = await supabase.rpc(cfg.rpc, {
      p_invoice_id: inv.id,
      p_txid: found.txid,
      p_confirmations: found.confirmations,
      p_amount_eur: eurAmount,
    });
    if (rpcErr) {
      results.push({ id: inv.id, error: rpcErr.message });
      continue;
    }
    const result = (rpcRes as any)?.result;
    if (result === "order_paid" && inv.pending_order_id) {
      triggerBitrefillFulfill(inv.pending_order_id);
      triggerKinguinFulfill(inv.pending_order_id);
      try {
        await autoForwardPaidOrder(supabase as any, inv.pending_order_id);
      } catch {}
    }
    results.push({ id: inv.id, result });
  }

  return { currency, scanned: list.length, results };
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
    const settled = await Promise.allSettled([
      processCurrency(supabase, "btc"),
      processCurrency(supabase, "ltc"),
      processCurrency(supabase, "eth"),
      processCurrency(supabase, "ton"),
      (async () => {
        const m = await import("@/lib/btcpay/btcpay.server");
        if (!(await m.loadConfig())) return { currency: "btcpay", skipped: true };
        return { currency: "btcpay", ...(await m.syncPendingInvoices(10)) };
      })(),
    ]);
    const report = settled.map((s) =>
      s.status === "fulfilled" ? s.value : { error: String((s as PromiseRejectedResult).reason) },
    );
    return jsonRes({ success: true, report });
  } catch (e) {
    return jsonRes({ success: false, error: (e as Error).message }, 500);
  }
}
