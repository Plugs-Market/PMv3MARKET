// Paiements crypto aux fournisseurs revendeurs (portage TanStack de reseller-payout).
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { decryptAES } from "@/lib/crypto/aes.server";
import { resellerFetch } from "@/lib/server/reseller-guard.server";
import {
  LITECOIN,
  deriveBtc,
  deriveEth,
  deriveLtc,
  loadMaster,
  type PayoutCurrency,
} from "@/lib/wallet/wallet-derive.server";
import * as btc from "@scure/btc-signer";
import { hex } from "@scure/base";
import { ethers } from "ethers";

const BTC_API = "https://blockstream.info/api";
const LTC_API = "https://litecoinspace.org/api";
const ETH_RPC = "https://ethereum-rpc.publicnode.com";
const UUID_RE = /^[0-9a-f-]{36}$/i;

const round2 = (n: number) => Math.round(n * 100) / 100;
const db = () => supabaseAdmin as any;

/* ------------------------------------------------------------------ rates */

let _rates: { ts: number; data: Record<string, number> } | null = null;
async function getRates(): Promise<Record<string, number>> {
  if (_rates && Date.now() - _rates.ts < 60_000) return _rates.data;
  const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,litecoin,ethereum&vs_currencies=eur");
  if (!res.ok) throw new Error("Impossible de récupérer les cours crypto");
  const d: any = await res.json();
  const data = {
    btc: Number(d?.bitcoin?.eur) || 0,
    ltc: Number(d?.litecoin?.eur) || 0,
    eth: Number(d?.ethereum?.eur) || 0,
  };
  _rates = { ts: Date.now(), data };
  return data;
}

async function feeRateSatPerVb(api: string, fallback: number): Promise<number> {
  try {
    const res = await fetch(`${api}/v1/fees/recommended`);
    if (res.ok) {
      const d: any = await res.json();
      const v = Number(d?.halfHourFee ?? d?.hourFee ?? d?.fastestFee);
      if (v > 0) return Math.min(Math.max(Math.ceil(v), 1), 500);
    }
  } catch { /* ignore */ }
  return fallback;
}

/* --------------------------------------------------------- utxo handling */

interface Utxo { txid: string; vout: number; value: number; address: string }
interface AddrKey { address: string; privKey: Uint8Array; pubKey: Uint8Array; path: string }

const estimateVsize = (inputs: number, outputs: number) => inputs * 68 + outputs * 31 + 10;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      out[i] = await fn(items[i] as T);
    }
  });
  await Promise.all(workers);
  return out;
}

async function collectUtxos(addrKeys: AddrKey[], api: string): Promise<Utxo[]> {
  const groups = await mapLimit(addrKeys, 12, async (ak) => {
    const found: Utxo[] = [];
    try {
      const res = await fetch(`${api}/address/${ak.address}/utxo`);
      if (!res.ok) return found;
      const data: any = await res.json();
      for (const u of data) found.push({ txid: u.txid, vout: u.vout, value: u.status?.value || u.value, address: ak.address });
    } catch { /* ignore */ }
    return found;
  });
  return groups.flat().sort((a, b) => b.value - a.value);
}

async function buildBtcLikeKeys(currency: "btc" | "ltc"): Promise<AddrKey[] | null> {
  const w = await loadMaster(db(), currency);
  if (!w) return null;
  const scanCount = Math.max(10, w.nextIndex + 20);
  const keys: AddrKey[] = [];
  for (let i = 0; i < scanCount; i++) {
    for (const change of [0, 1]) {
      const d = currency === "btc" ? deriveBtc(w.master, change, i) : deriveLtc(w.master, change, i);
      keys.push({ address: d.address, privKey: d.privateKey!, pubKey: d.publicKey!, path: d.path });
    }
  }
  return keys;
}

async function sendBtcLike(
  currency: "btc" | "ltc",
  addrKeys: AddrKey[],
  utxos: Utxo[],
  destination: string,
  amountSats: number,
  feeRate: number,
): Promise<{ txid: string; feeSats: number }> {
  const network = currency === "ltc" ? LITECOIN : undefined;
  const api = currency === "ltc" ? LTC_API : BTC_API;
  const addrMap = new Map(addrKeys.map((a) => [a.address, a]));

  const selected: Utxo[] = [];
  let selectedValue = 0;
  for (const u of utxos) {
    selected.push(u);
    selectedValue += u.value;
    if (selectedValue >= amountSats + estimateVsize(selected.length, 2) * feeRate) break;
  }
  const feeSats = estimateVsize(selected.length, 2) * feeRate;
  if (selectedValue < amountSats + feeSats) throw new Error("Solde insuffisant");

  const changeValue = selectedValue - amountSats - feeSats;
  const tx = new btc.Transaction();
  for (const u of selected) {
    const ak = addrMap.get(u.address)!;
    const payment = network ? btc.p2wpkh(ak.pubKey, network) : btc.p2wpkh(ak.pubKey);
    tx.addInput({ txid: u.txid, index: u.vout, witnessUtxo: { script: payment.script, amount: BigInt(u.value) } });
  }
  if (network) tx.addOutputAddress(destination, BigInt(amountSats), network);
  else tx.addOutputAddress(destination, BigInt(amountSats));

  if (changeValue > 546) {
    const changeAddr = addrKeys.find((a) => a.path.includes("/1/"))?.address || addrKeys[0]!.address;
    if (network) tx.addOutputAddress(changeAddr, BigInt(changeValue), network);
    else tx.addOutputAddress(changeAddr, BigInt(changeValue));
  }

  for (const u of selected) tx.sign(addrMap.get(u.address)!.privKey);
  tx.finalize();

  const rawHex = hex.encode(tx.extract());
  const res = await fetch(`${api}/tx`, { method: "POST", body: rawHex });
  if (!res.ok) throw new Error(`Diffusion refusée: ${(await res.text()).slice(0, 180)}`);
  return { txid: (await res.text()).trim(), feeSats };
}

/* ------------------------------------------------------- currency choice */

interface Candidate {
  currency: PayoutCurrency;
  destination: string;
  feeEur: number;
  amountCrypto: number;
  ctx: any;
}

async function evaluateBtcLike(currency: "btc" | "ltc", destination: string, amountEur: number, rate: number): Promise<Candidate | null> {
  if (!rate) return null;
  const api = currency === "ltc" ? LTC_API : BTC_API;
  const keys = await buildBtcLikeKeys(currency);
  if (!keys) return null;
  const [utxos, feeRate] = await Promise.all([collectUtxos(keys, api), feeRateSatPerVb(api, currency === "btc" ? 6 : 2)]);
  if (utxos.length === 0) return null;

  const amountCrypto = amountEur / rate;
  const amountSats = Math.round(amountCrypto * 1e8);
  if (amountSats < 546) return null;

  let selectedValue = 0;
  let inputs = 0;
  for (const u of utxos) {
    inputs++;
    selectedValue += u.value;
    if (selectedValue >= amountSats + estimateVsize(inputs, 2) * feeRate) break;
  }
  const feeSats = estimateVsize(inputs, 2) * feeRate;
  if (selectedValue < amountSats + feeSats) return null;

  return {
    currency,
    destination,
    feeEur: round2((feeSats / 1e8) * rate),
    amountCrypto: amountSats / 1e8,
    ctx: { keys, utxos, feeRate, amountSats },
  };
}

async function evaluateEth(destination: string, amountEur: number, rate: number): Promise<Candidate | null> {
  if (!rate) return null;
  const w = await loadMaster(db(), "eth");
  if (!w) return null;

  const provider = new ethers.JsonRpcProvider(ETH_RPC);
  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ?? BigInt(0);
  if (gasPrice === BigInt(0)) return null;
  const GAS_LIMIT = BigInt(21000);
  const gasCost = gasPrice * GAS_LIMIT;

  const amountWei = ethers.parseEther((amountEur / rate).toFixed(18));
  const scanCount = Math.max(5, w.nextIndex + 20);
  const derived = Array.from({ length: scanCount }, (_, i) => deriveEth(w.mnemonic, 0, i));
  const balances = await mapLimit(derived, 10, async (d) => {
    try { return await provider.getBalance(d.address); } catch { return BigInt(0); }
  });

  for (let i = 0; i < derived.length; i++) {
    if ((balances[i] as bigint) >= amountWei + gasCost) {
      const d = derived[i]!;
      return {
        currency: "eth",
        destination,
        feeEur: round2((Number(gasCost) / 1e18) * rate),
        amountCrypto: Number(amountWei) / 1e18,
        ctx: { privateKey: d.privateKey, from: d.address, amountWei, gasPrice, gasLimit: GAS_LIMIT },
      };
    }
  }
  return null;
}

async function executeCandidate(c: Candidate): Promise<{ txid: string }> {
  if (c.currency === "eth") {
    const provider = new ethers.JsonRpcProvider(ETH_RPC);
    const wallet = new ethers.Wallet(c.ctx.privateKey, provider);
    const nonce = await provider.getTransactionCount(c.ctx.from, "pending");
    const sent = await wallet.sendTransaction({
      to: c.destination,
      value: c.ctx.amountWei,
      gasLimit: c.ctx.gasLimit,
      gasPrice: c.ctx.gasPrice,
      nonce,
      chainId: BigInt(1),
      type: 0,
    });
    return { txid: sent.hash };
  }
  const r = await sendBtcLike(c.currency as "btc" | "ltc", c.ctx.keys, c.ctx.utxos, c.destination, c.ctx.amountSats, c.ctx.feeRate);
  return { txid: r.txid };
}

/* ------------------------------------------------- supplier address sync */

function addrValid(currency: PayoutCurrency, a: unknown): a is string {
  if (typeof a !== "string") return false;
  if (currency === "btc") return /^bc1[a-z0-9]{25,70}$/i.test(a);
  if (currency === "ltc") return /^ltc1[a-z0-9]{25,70}$/i.test(a);
  return /^0x[a-fA-F0-9]{40}$/.test(a);
}

async function syncAddresses(source: any): Promise<Record<string, string>> {
  const apiKey = await decryptAES(source.api_key_encrypted);
  const res = await resellerFetch(String(source.base_url), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
    body: JSON.stringify({ action: "payout_addresses" }),
  });
  const text = await res.text();
  let data: any = {};
  try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 200) }; }
  if (!res.ok || !data?.addresses) throw new Error(data?.error || `Fournisseur: HTTP ${res.status}`);

  const clean: Record<string, string> = {};
  for (const cur of ["btc", "ltc", "eth"] as PayoutCurrency[]) {
    if (addrValid(cur, data.addresses[cur])) clean[cur] = data.addresses[cur];
  }
  if (Object.keys(clean).length === 0) throw new Error("Aucune adresse crypto valide renvoyée par le fournisseur");

  await db()
    .from("reseller_sources")
    .update({ payout_addresses: clean, payout_addresses_synced_at: new Date().toISOString() })
    .eq("id", source.id);
  return clean;
}

async function getSupplierAddresses(source: any): Promise<Record<string, string>> {
  const addresses: Record<string, string> = source.payout_addresses || {};
  if (Object.keys(addresses).length === 0) return syncAddresses(source);
  return addresses;
}

function notifySupplierSale(
  source: any,
  payout: any,
  tx: { currency: string; destination: string; cryptoAmount: number; txid: string; amountEur: number },
): void {
  void (async () => {
    try {
      const apiKey = await decryptAES(source.api_key_encrypted);
      const { data: settings } = await db().from("site_settings").select("site_title").limit(1).maybeSingle();
      await resellerFetch(String(source.base_url), {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
        body: JSON.stringify({
          action: "notify_sale",
          remote_order_ref: payout.order_id,
          buyer_shop: settings?.site_title || null,
          amount_eur: tx.amountEur,
          currency: tx.currency,
          crypto_amount: tx.cryptoAmount,
          destination_address: tx.destination,
          txid: tx.txid,
          items: payout.items || [],
          status: "received",
        }),
      });
    } catch (e) {
      console.error("[reseller-payout] notify_sale", (e as Error).message);
    }
  })();
}

/* ------------------------------------------------------------- processing */

async function ensurePayout(orderId: string, sourceId: string) {
  const supabase = db();
  const { data: existing } = await supabase
    .from("reseller_payouts")
    .select("*")
    .eq("order_id", orderId)
    .eq("source_id", sourceId)
    .maybeSingle();
  if (existing) return existing;

  const { data: source } = await supabase
    .from("reseller_sources")
    .select("id, label, default_markup_percent")
    .eq("id", sourceId)
    .maybeSingle();
  if (!source) return null;

  const { data: items } = await supabase
    .from("order_items")
    .select(
      "product_id, product_name, variant_label, price, quantity, reseller_source_id, reseller_source_label, reseller_unit_cost_eur, reseller_markup_percent, reseller_supplier_name",
    )
    .eq("order_id", orderId);
  if (!items || items.length === 0) return null;

  const { data: prods } = await supabase
    .from("products")
    .select("id, reseller_source_id, reseller_meta")
    .in("id", items.map((i: any) => i.product_id).filter(Boolean));

  const info = new Map<string, any>();
  for (const p of prods || []) {
    const meta = (p.reseller_meta || {}) as any;
    const matches =
      p.reseller_source_id === sourceId ||
      String(meta.supplier_label || "").toLowerCase() === String(source.label || "").toLowerCase();
    if (!matches) continue;
    info.set(p.id, {
      markup: Number(meta.markup_percent) || Number(source.default_markup_percent) || 0,
      reseller_price: meta.reseller_price != null ? Number(meta.reseller_price) : null,
      supplier_name: meta.supplier_name || null,
    });
  }

  let amount = 0;
  const payoutItems: any[] = [];
  for (const it of items) {
    const snapshotMatches =
      it.reseller_source_id === sourceId ||
      (!it.reseller_source_id &&
        !!it.reseller_source_label &&
        String(it.reseller_source_label).toLowerCase() === String(source.label || "").toLowerCase());
    const i = snapshotMatches
      ? {
          markup:
            it.reseller_markup_percent != null
              ? Number(it.reseller_markup_percent)
              : Number(source.default_markup_percent) || 0,
          reseller_price: it.reseller_unit_cost_eur != null ? Number(it.reseller_unit_cost_eur) : null,
          supplier_name: it.reseller_supplier_name || null,
        }
      : info.get(it.product_id);
    if (!i) continue;
    const qty = Number(it.quantity || 1);
    const unitCost = i.reseller_price != null && i.reseller_price > 0 ? i.reseller_price : Number(it.price) / (1 + i.markup / 100);
    amount += unitCost * qty;
    payoutItems.push({
      product_name: i.supplier_name || it.product_name,
      variant_label: it.variant_label,
      quantity: qty,
      unit_cost_eur: round2(unitCost),
    });
  }
  if (amount <= 0) return null;

  const { data: created } = await supabase
    .from("reseller_payouts")
    .insert({
      order_id: orderId,
      source_id: sourceId,
      source_label: source.label,
      amount_eur: round2(amount),
      items: payoutItems,
      status: "pending",
    })
    .select("*")
    .single();
  return created;
}

async function processPayout(payout: any, forceCurrency?: PayoutCurrency | null): Promise<{ status: string; message: string }> {
  const supabase = db();
  const fail = async (msg: string) => {
    await supabase
      .from("reseller_payouts")
      .update({ status: "failed", error: msg.slice(0, 500), attempts: (payout.attempts || 0) + 1 })
      .eq("id", payout.id);
    return { status: "failed", message: msg };
  };

  const { data: source } = await supabase.from("reseller_sources").select("*").eq("id", payout.source_id).maybeSingle();
  if (!source) return await fail("Source revendeur introuvable");
  const manual = !!forceCurrency;
  if (!manual && !source.payout_enabled) return await fail("Paiement automatique désactivé pour cette source");

  const amountEur = Number(payout.amount_eur) || 0;
  if (amountEur <= 0) return await fail("Montant invalide");
  const maxEur = Number(source.payout_max_eur) || 0;
  if (!manual && maxEur > 0 && amountEur > maxEur) {
    await supabase
      .from("reseller_payouts")
      .update({ status: "manual", error: `Montant supérieur au plafond (${maxEur}€) — validation manuelle requise` })
      .eq("id", payout.id);
    return { status: "manual", message: "Plafond dépassé, validation manuelle requise" };
  }

  const { data: locked } = await supabase
    .from("reseller_payouts")
    .update({ status: "processing", error: null })
    .eq("id", payout.id)
    .in("status", ["pending", "failed", "manual"])
    .select("id")
    .maybeSingle();
  if (!locked) return { status: "skipped", message: "Déjà en cours de traitement" };

  try {
    const addresses = await getSupplierAddresses(source);
    const rates = await getRates();
    const candidates: Candidate[] = [];
    const wanted = forceCurrency ? [forceCurrency] : (["btc", "ltc", "eth"] as PayoutCurrency[]);
    for (const cur of wanted) {
      if (cur === "ton") continue; // paiement revendeur TON non pris en charge
      const dest = addresses[cur];
      if (!addrValid(cur, dest)) continue;
      try {
        const c = cur === "eth"
          ? await evaluateEth(dest, amountEur, rates.eth as number)
          : await evaluateBtcLike(cur, dest, amountEur, rates[cur] as number);
        if (c) candidates.push(c);
      } catch (e) {
        console.error(`[reseller-payout] evaluate ${cur}`, (e as Error).message);
      }
    }

    if (candidates.length === 0) return await fail("Aucun wallet ne dispose d'un solde suffisant pour régler ce fournisseur");

    candidates.sort((a, b) => a.feeEur - b.feeEur);
    const chosen = candidates[0]!;
    const { txid } = await executeCandidate(chosen);

    await supabase
      .from("reseller_payouts")
      .update({
        status: "sent",
        currency: chosen.currency,
        destination_address: chosen.destination,
        crypto_amount: chosen.amountCrypto,
        fee_eur: chosen.feeEur,
        txid,
        error: null,
        attempts: (payout.attempts || 0) + 1,
        sent_at: new Date().toISOString(),
      })
      .eq("id", payout.id);

    notifySupplierSale(source, payout, {
      currency: chosen.currency,
      destination: chosen.destination,
      cryptoAmount: chosen.amountCrypto,
      txid,
      amountEur,
    });

    return { status: "sent", message: `${amountEur}€ envoyés en ${chosen.currency.toUpperCase()} (${txid.slice(0, 16)}…)` };
  } catch (e) {
    return await fail((e as Error).message || "Erreur inconnue");
  }
}

/* ---------------------------------------------------------------- router */

export async function handleResellerPayout(body: Record<string, any>) {
  const action = String(body?.action || "process");
  await requireAdmin(body?.session_token ?? null);
  const supabase = db();

  if (action === "list") {
    const { data } = await supabase.from("reseller_payouts").select("*").order("created_at", { ascending: false }).limit(100);
    return { success: true, payouts: data || [] };
  }

  if (action === "cancel") {
    const id = String(body.id || "");
    if (!id) throw new Error("id requis");
    const { error } = await supabase
      .from("reseller_payouts")
      .update({ status: "skipped", error: "Annulé manuellement" })
      .eq("id", id)
      .neq("status", "sent");
    if (error) throw new Error(error.message);
    return { success: true };
  }

  if (action === "sync_addresses") {
    const { data: source } = await supabase
      .from("reseller_sources")
      .select("*")
      .eq("id", String(body.source_id || ""))
      .maybeSingle();
    if (!source) throw new Error("Source introuvable");
    const addresses = await syncAddresses(source);
    return { success: true, addresses };
  }

  if (action === "payout_options") {
    const orderId = String(body.order_id || "");
    const sourceId = String(body.source_id || "");
    if (!UUID_RE.test(orderId) || !UUID_RE.test(sourceId)) throw new Error("Paramètres invalides");
    const payout = await ensurePayout(orderId, sourceId);
    if (!payout) throw new Error("Aucun montant à régler pour ce fournisseur");
    if (payout.status === "sent") return { success: true, already_paid: true, payout, options: [] };

    const { data: source } = await supabase.from("reseller_sources").select("*").eq("id", sourceId).maybeSingle();
    if (!source) throw new Error("Fournisseur introuvable");
    const addresses = await getSupplierAddresses(source);

    const amountEur = Number(payout.amount_eur) || 0;
    const rates = await getRates();
    const options = await Promise.all(
      (["btc", "ltc", "eth"] as PayoutCurrency[]).map(async (cur) => {
        if (cur === "ton") return { currency: cur, available: false, reason: "TON non pris en charge pour les paiements revendeurs" };
        const dest = addresses[cur];
        if (!addrValid(cur, dest)) return { currency: cur, available: false, reason: "Non activé par le revendeur" };
        try {
          const c = cur === "eth"
            ? await evaluateEth(dest, amountEur, rates.eth as number)
            : await evaluateBtcLike(cur, dest, amountEur, rates[cur] as number);
          if (!c) return { currency: cur, available: false, reason: "Solde insuffisant sur votre wallet" };
          return { currency: cur, available: true, fee_eur: c.feeEur, crypto_amount: c.amountCrypto, destination: c.destination };
        } catch (e) {
          return { currency: cur, available: false, reason: (e as Error).message };
        }
      }),
    );
    return { success: true, payout, amount_eur: amountEur, options };
  }

  if (action === "pay_order") {
    const orderId = String(body.order_id || "");
    const sourceId = String(body.source_id || "");
    const currency = String(body.currency || "").toLowerCase() as PayoutCurrency;
    if (!UUID_RE.test(orderId) || !UUID_RE.test(sourceId)) throw new Error("Paramètres invalides");
    if (!["btc", "ltc", "eth"].includes(currency)) throw new Error("Devise invalide");

    const payout = await ensurePayout(orderId, sourceId);
    if (!payout) throw new Error("Aucun montant à régler pour ce fournisseur");
    if (payout.status === "sent") throw new Error("Ce fournisseur a déjà été payé pour cette commande");
    if (payout.status === "processing") {
      const started = new Date(payout.updated_at || payout.created_at || 0).getTime();
      if (Date.now() - started < 10 * 60 * 1000) throw new Error("Un paiement est déjà en cours pour ce fournisseur");
      await supabase
        .from("reseller_payouts")
        .update({ status: "failed", error: "Traitement interrompu — repris manuellement" })
        .eq("id", payout.id);
      payout.status = "failed";
    }

    const r = await processPayout(payout, currency);
    if (r.status !== "sent") throw new Error(r.message);
    const { data: fresh } = await supabase.from("reseller_payouts").select("*").eq("id", payout.id).maybeSingle();
    return { success: true, ...r, payout: fresh };
  }

  if (action === "retry" || action === "send_now") {
    const { data: payout } = await supabase.from("reseller_payouts").select("*").eq("id", String(body.id || "")).maybeSingle();
    if (!payout) throw new Error("Paiement introuvable");
    if (payout.status === "sent") throw new Error("Paiement déjà envoyé");
    const r = await processPayout(payout);
    return { success: r.status === "sent", ...r };
  }

  if (action === "process") {
    let q = supabase.from("reseller_payouts").select("*").eq("status", "pending");
    if (body.order_id) q = q.eq("order_id", String(body.order_id));
    const { data: pendings } = await q.order("created_at", { ascending: true }).limit(10);
    const results: any[] = [];
    for (const p of pendings || []) {
      const r = await processPayout(p);
      results.push({ id: p.id, ...r });
    }
    return { success: true, processed: results.length, results };
  }

  throw new Error("Action inconnue");
}
