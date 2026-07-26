// Auto-payout to reseller suppliers.
//
// When an order reaches the "livree" status, a DB trigger queues one
// `reseller_payouts` row per supplier (cost price = sale price / (1 + markup)).
// This function settles those rows by sending crypto from this shop's own
// HD wallets (BTC / LTC / ETH) to the supplier's receiving address, picking
// automatically the currency with a sufficient balance and the cheapest fees.
//
// Actions:
//   process (internal or admin) | list | retry | cancel | sync_addresses | stats
//
// Auth: admin session token, or service-role Bearer token (internal trigger).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { decryptAES } from "../_shared/aes.ts";
import { loadMaster, deriveBtc, deriveLtc, deriveEth, LITECOIN, type PayoutCurrency } from "../_shared/wallet-derive.ts";
import * as btc from "https://esm.sh/@scure/btc-signer@1.2.1";
import { hex } from "https://esm.sh/@scure/base@1.1.5";
import { ethers } from "https://esm.sh/ethers@6.13.4";
import { resellerFetch, safeFetch, timingSafeEqualStr } from "../_shared/reseller-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const BTC_API = "https://blockstream.info/api";
const LTC_API = "https://litecoinspace.org/api";
const ETH_RPC = "https://ethereum-rpc.publicnode.com";

const round2 = (n: number) => Math.round(n * 100) / 100;

async function validateAdmin(supabase: any, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

/* ------------------------------------------------------------------ rates */

let _rates: { ts: number; data: Record<string, number> } | null = null;
async function getRates(): Promise<Record<string, number>> {
  if (_rates && Date.now() - _rates.ts < 60_000) return _rates.data;
  const res = await fetch(
    "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,litecoin,ethereum&vs_currencies=eur",
  );
  if (!res.ok) throw new Error("Impossible de récupérer les cours crypto");
  const d = await res.json();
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
      const d = await res.json();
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
      out[i] = await fn(items[i]);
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
      const data = await res.json();
      for (const u of data) {
        found.push({ txid: u.txid, vout: u.vout, value: u.status?.value || u.value, address: ak.address });
      }
    } catch { /* ignore */ }
    return found;
  });
  return groups.flat().sort((a, b) => b.value - a.value);
}


async function buildBtcLikeKeys(supabase: any, currency: "btc" | "ltc"): Promise<AddrKey[] | null> {
  const w = await loadMaster(supabase, currency);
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
    const changeAddr = addrKeys.find((a) => a.path.includes("/1/"))?.address || addrKeys[0].address;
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

async function evaluateBtcLike(
  supabase: any,
  currency: "btc" | "ltc",
  destination: string,
  amountEur: number,
  rate: number,
): Promise<Candidate | null> {
  if (!rate) return null;
  const api = currency === "ltc" ? LTC_API : BTC_API;
  const keys = await buildBtcLikeKeys(supabase, currency);
  if (!keys) return null;
  const [utxos, feeRate] = await Promise.all([
    collectUtxos(keys, api),
    feeRateSatPerVb(api, currency === "btc" ? 6 : 2),
  ]);
  if (utxos.length === 0) return null;


  const amountCrypto = amountEur / rate;
  const amountSats = Math.round(amountCrypto * 1e8);
  if (amountSats < 546) return null;

  // Worst-case fee with a greedy selection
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

async function evaluateEth(
  supabase: any,
  destination: string,
  amountEur: number,
  rate: number,
): Promise<Candidate | null> {
  if (!rate) return null;
  const w = await loadMaster(supabase, "eth");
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
    if (balances[i] >= amountWei + gasCost) {
      const d = derived[i];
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
  const r = await sendBtcLike(
    c.currency as "btc" | "ltc",
    c.ctx.keys,
    c.ctx.utxos,
    c.destination,
    c.ctx.amountSats,
    c.ctx.feeRate,
  );
  return { txid: r.txid };
}

/* ------------------------------------------------- supplier address sync */

function addrValid(currency: PayoutCurrency, a: unknown): a is string {
  if (typeof a !== "string") return false;
  if (currency === "btc") return /^bc1[a-z0-9]{25,70}$/i.test(a);
  if (currency === "ltc") return /^ltc1[a-z0-9]{25,70}$/i.test(a);
  return /^0x[a-fA-F0-9]{40}$/.test(a);
}

async function syncAddresses(supabase: any, source: any): Promise<Record<string, string>> {
  const apiKey = await decryptAES(source.api_key_encrypted);
  // safeFetch : la clé API du fournisseur ne part jamais en clair (HTTPS
  // obligatoire) ni vers une destination interne.
  const res = await resellerFetch(String(source.base_url), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
    body: JSON.stringify({ action: "payout_addresses" }),
  });
  const text = await res.text();
  let data: any = {};
  try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 200) }; }
  if (!res.ok || !data?.addresses) {
    throw new Error(data?.error || `Fournisseur: HTTP ${res.status}`);
  }
  const clean: Record<string, string> = {};
  for (const cur of ["btc", "ltc", "eth"] as PayoutCurrency[]) {
    if (addrValid(cur, data.addresses[cur])) clean[cur] = data.addresses[cur];
  }
  if (Object.keys(clean).length === 0) throw new Error("Aucune adresse crypto valide renvoyée par le fournisseur");

  await supabase
    .from("reseller_sources")
    .update({ payout_addresses: clean, payout_addresses_synced_at: new Date().toISOString() })
    .eq("id", source.id);
  return clean;
}

/* ------------------------------------------------ supplier sale reporting */

function notifySupplierSale(
  supabase: any,
  source: any,
  payout: any,
  tx: { currency: string; destination: string; cryptoAmount: number; txid: string; amountEur: number },
): void {
  (async () => {
    try {
      const apiKey = await decryptAES(source.api_key_encrypted);
      const { data: settings } = await supabase
        .from("site_settings")
        .select("site_title")
        .limit(1)
        .maybeSingle();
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


/**
 * Retourne (ou crée) la ligne de paiement fournisseur pour une commande + source.
 * Le montant correspond au coût d'achat des produits importés de ce fournisseur.
 */
async function ensurePayout(supabase: any, orderId: string, sourceId: string) {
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
    // Snapshot revendeur conservé sur la ligne de commande (produit supprimable)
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
    const unitCost =
      i.reseller_price != null && i.reseller_price > 0
        ? i.reseller_price
        : Number(it.price) / (1 + i.markup / 100);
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

/** Adresses de réception du fournisseur (sync auto si nécessaire). */
async function getSupplierAddresses(supabase: any, source: any): Promise<Record<string, string>> {
  let addresses: Record<string, string> = source.payout_addresses || {};
  if (Object.keys(addresses).length === 0) addresses = await syncAddresses(supabase, source);
  return addresses;
}

async function processPayout(supabase: any, payout: any, forceCurrency?: PayoutCurrency | null): Promise<{ status: string; message: string }> {

  const fail = async (msg: string) => {
    await supabase
      .from("reseller_payouts")
      .update({ status: "failed", error: msg.slice(0, 500), attempts: (payout.attempts || 0) + 1 })
      .eq("id", payout.id);
    return { status: "failed", message: msg };
  };

  const { data: source } = await supabase
    .from("reseller_sources")
    .select("*")
    .eq("id", payout.source_id)
    .maybeSingle();
  if (!source) return await fail("Source revendeur introuvable");
  // Paiement manuel (devise imposée par l'admin) : on ignore les garde-fous
  // du paiement automatique (activation + plafond).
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

  // Lock the row so concurrent runs don't double-send
  const { data: locked } = await supabase
    .from("reseller_payouts")
    .update({ status: "processing", error: null })
    .eq("id", payout.id)
    .in("status", ["pending", "failed", "manual"])
    .select("id")
    .maybeSingle();
  if (!locked) return { status: "skipped", message: "Déjà en cours de traitement" };

  try {
    const addresses = await getSupplierAddresses(supabase, source);

    const rates = await getRates();
    const candidates: Candidate[] = [];
    const wanted = forceCurrency ? [forceCurrency] : (["btc", "ltc", "eth"] as PayoutCurrency[]);
    for (const cur of wanted) {
      const dest = addresses[cur];
      if (!addrValid(cur, dest)) continue;

      try {
        const c = cur === "eth"
          ? await evaluateEth(supabase, dest, amountEur, rates.eth)
          : await evaluateBtcLike(supabase, cur, dest, amountEur, rates[cur]);
        if (c) candidates.push(c);
      } catch (e) {
        console.error(`[reseller-payout] evaluate ${cur}`, (e as Error).message);
      }
    }

    if (candidates.length === 0) {
      return await fail("Aucun wallet ne dispose d'un solde suffisant pour régler ce fournisseur");
    }

    candidates.sort((a, b) => a.feeEur - b.feeEur);
    const chosen = candidates[0];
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

    // Let the supplier record this purchase as one of its reseller sales.
    notifySupplierSale(supabase, source, payout, {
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

/* ------------------------------------------------------------------ serve */

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "process");

    const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    // Comparaison en temps constant du jeton de service (appel interne).
    const isInternal = bearer.length > 20 && timingSafeEqualStr(bearer, serviceKey);
    const admin = isInternal ? null : await validateAdmin(supabase, body?.session_token || null);
    if (!isInternal && !admin) return json({ error: "Accès refusé" }, 403);

    if (action === "list") {
      const { data } = await supabase
        .from("reseller_payouts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      return json({ success: true, payouts: data || [] });
    }

    if (action === "cancel") {
      if (!admin) return json({ error: "Accès refusé" }, 403);
      const id = String(body.id || "");
      if (!id) return json({ error: "id requis" }, 400);
      const { error } = await supabase
        .from("reseller_payouts")
        .update({ status: "skipped", error: "Annulé manuellement" })
        .eq("id", id)
        .neq("status", "sent");
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "sync_addresses") {
      if (!admin) return json({ error: "Accès refusé" }, 403);
      const { data: source } = await supabase
        .from("reseller_sources")
        .select("*")
        .eq("id", String(body.source_id || ""))
        .maybeSingle();
      if (!source) return json({ error: "Source introuvable" }, 404);
      const addresses = await syncAddresses(supabase, source);
      return json({ success: true, addresses });
    }

    // Options de paiement manuel : devises acceptées par le fournisseur ET
    // couvertes par le solde de nos wallets.
    if (action === "payout_options") {
      if (!admin) return json({ error: "Accès refusé" }, 403);
      const orderId = String(body.order_id || "");
      const sourceId = String(body.source_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^[0-9a-f-]{36}$/i.test(sourceId)) {
        return json({ error: "Paramètres invalides" }, 400);
      }
      const payout = await ensurePayout(supabase, orderId, sourceId);
      if (!payout) return json({ error: "Aucun montant à régler pour ce fournisseur" }, 400);
      if (payout.status === "sent") {
        return json({ success: true, already_paid: true, payout, options: [] });
      }
      const { data: source } = await supabase
        .from("reseller_sources").select("*").eq("id", sourceId).maybeSingle();
      if (!source) return json({ error: "Fournisseur introuvable" }, 404);

      let addresses: Record<string, string> = {};
      try {
        addresses = await getSupplierAddresses(supabase, source);
      } catch (e) {
        return json({ error: (e as Error).message }, 400);
      }

      const amountEur = Number(payout.amount_eur) || 0;
      const rates = await getRates();
      // Les 3 devises sont évaluées en parallèle : chaque évaluation fait
      // beaucoup d'appels réseau, en série le dialogue mettait ~30s à s'ouvrir.
      const options = await Promise.all(
        (["btc", "ltc", "eth"] as PayoutCurrency[]).map(async (cur) => {
          const dest = addresses[cur];
          if (!addrValid(cur, dest)) {
            return { currency: cur, available: false, reason: "Non activé par le revendeur" };
          }
          try {
            const c = cur === "eth"
              ? await evaluateEth(supabase, dest, amountEur, rates.eth)
              : await evaluateBtcLike(supabase, cur, dest, amountEur, rates[cur]);
            if (!c) return { currency: cur, available: false, reason: "Solde insuffisant sur votre wallet" };
            return {
              currency: cur,
              available: true,
              fee_eur: c.feeEur,
              crypto_amount: c.amountCrypto,
              destination: c.destination,
            };
          } catch (e) {
            return { currency: cur, available: false, reason: (e as Error).message };
          }
        }),
      );
      return json({ success: true, payout, amount_eur: amountEur, options });

    }

    // Paiement manuel du fournisseur dans la devise choisie par l'admin.
    if (action === "pay_order") {
      if (!admin) return json({ error: "Accès refusé" }, 403);
      const orderId = String(body.order_id || "");
      const sourceId = String(body.source_id || "");
      const currency = String(body.currency || "").toLowerCase() as PayoutCurrency;
      if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^[0-9a-f-]{36}$/i.test(sourceId)) {
        return json({ error: "Paramètres invalides" }, 400);
      }
      if (!["btc", "ltc", "eth"].includes(currency)) return json({ error: "Devise invalide" }, 400);

      const payout = await ensurePayout(supabase, orderId, sourceId);
      if (!payout) return json({ error: "Aucun montant à régler pour ce fournisseur" }, 400);
      if (payout.status === "sent") return json({ error: "Ce fournisseur a déjà été payé pour cette commande" }, 400);
      // Un paiement resté bloqué en "processing" (fonction interrompue) doit
      // pouvoir être repris après 10 minutes.
      if (payout.status === "processing") {
        const started = new Date(payout.updated_at || payout.created_at || 0).getTime();
        if (Date.now() - started < 10 * 60 * 1000) {
          return json({ error: "Un paiement est déjà en cours pour ce fournisseur" }, 400);
        }
        await supabase
          .from("reseller_payouts")
          .update({ status: "failed", error: "Traitement interrompu — repris manuellement" })
          .eq("id", payout.id);
        payout.status = "failed";
      }

      const r = await processPayout(supabase, payout, currency);
      if (r.status !== "sent") return json({ error: r.message }, 400);

      const { data: fresh } = await supabase
        .from("reseller_payouts").select("*").eq("id", payout.id).maybeSingle();
      return json({ success: true, ...r, payout: fresh });
    }


    if (action === "retry" || action === "send_now") {
      if (!admin) return json({ error: "Accès refusé" }, 403);
      const { data: payout } = await supabase
        .from("reseller_payouts")
        .select("*")
        .eq("id", String(body.id || ""))
        .maybeSingle();
      if (!payout) return json({ error: "Paiement introuvable" }, 404);
      if (payout.status === "sent") return json({ error: "Paiement déjà envoyé" }, 400);
      const r = await processPayout(supabase, payout);
      return json({ success: r.status === "sent", ...r });
    }

    if (action === "process") {
      let q = supabase.from("reseller_payouts").select("*").eq("status", "pending");
      if (body.order_id) q = q.eq("order_id", String(body.order_id));
      const { data: pendings } = await q.order("created_at", { ascending: true }).limit(10);

      const results: any[] = [];
      for (const p of pendings || []) {
        const r = await processPayout(supabase, p);
        results.push({ id: p.id, ...r });
      }
      return json({ success: true, processed: results.length, results });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    console.error("[reseller-payout]", e);
    return json({ error: (e as Error)?.message || "Erreur interne" }, 500);
  }
});
