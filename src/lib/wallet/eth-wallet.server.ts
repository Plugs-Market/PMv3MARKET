/**
 * Wallet Ethereum (portage fidèle de l'edge function `admin-eth-wallet`).
 * Dérivation BIP44 m/44'/60'/0'/change/index, scan Blockscout, retrait via ethers.
 */
import * as bip39 from "bip39";
import { HDKey } from "@scure/bip32";
import { keccak_256 } from "@noble/hashes/sha3";
import { bytesToHex } from "@noble/hashes/utils";
import { ethNetwork, ethGetBalances, ETH_ESTIMATE_BUDGET_MS } from "./chain-read.server";
import { verifyShopPassword, authorizeWalletWithdrawal } from "./admin-attestation.server";
import { parseRequestedWei, planEthWithdrawal, type EthSource } from "./eth-partial.server";
import { verifiedEthProvider, lightEthClient, assertEthNetwork, assertEthDestination, reserveEthFees, executeEthPlan, assertEthSourceUnchanged, ETH_GAS, boostGasPrice } from "./eth-execution.server";
import { ethers } from "ethers";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { decryptAES, encryptAES } from "@/lib/crypto/aes.server";

type Any = any;

const ETH_BLOCKSCOUT_HEADERS = { Accept: "application/json" };
const balanceCache = new Map<number, { ts: number; data: Any }>();
const txCache = new Map<number, { ts: number; data: Any }>();
// Hints affect ordering only; no cached amount is used to prepare a transfer.
const balanceOrderHints = new Map<number, Map<string, bigint>>();
function rememberBalances(chainId: number, balances: Map<string, bigint | null>) {
  const hints = balanceOrderHints.get(chainId) ?? new Map<string, bigint>();
  for (const [address, balance] of balances) if (balance !== null) hints.set(address, balance);
  while (hints.size > 10000) {
    const oldest = hints.keys().next().value;
    if (oldest === undefined) break;
    hints.delete(oldest);
  }
  balanceOrderHints.set(chainId, hints);
}
type PreparationBudget = { deadline: number; signal: AbortSignal; unread: number; provider?: ethers.JsonRpcProvider };
function checkBudget(budget?: PreparationBudget) {
  if (budget && (budget.signal.aborted || Date.now() >= budget.deadline)) throw new Error("Délai de préparation dépassé");
}

const fail = (error: string) => ({ success: false, error });

function hexToBytes(h: string): Uint8Array {
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < h.length; i += 2) bytes[i / 2] = parseInt(h.substring(i, i + 2), 16);
  return bytes;
}

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  base = base % mod;
  while (exp > 0n) {
    if (exp % 2n === 1n) result = (result * base) % mod;
    exp = exp / 2n;
    base = (base * base) % mod;
  }
  return result;
}

function bigIntToBytes(n: bigint, length: number): Uint8Array {
  return hexToBytes(n.toString(16).padStart(length * 2, "0"));
}

function pubKeyToEthAddress(compressedPubKey: Uint8Array): string {
  const p = BigInt("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F");
  const x = BigInt("0x" + bytesToHex(compressedPubKey.slice(1)));
  const prefix = compressedPubKey[0];

  const y2 = (modPow(x, 3n, p) + 7n) % p;
  let y = modPow(y2, (p + 1n) / 4n, p);
  const isEven = y % 2n === 0n;
  const wantEven = prefix === 0x02;
  if (isEven !== wantEven) y = p - y;

  const uncompressed = new Uint8Array(64);
  uncompressed.set(bigIntToBytes(x, 32), 0);
  uncompressed.set(bigIntToBytes(y, 32), 32);

  const addrHex = bytesToHex(keccak_256(uncompressed).slice(12));
  const addrHash = bytesToHex(keccak_256(new TextEncoder().encode(addrHex)));
  let checksumAddr = "0x";
  for (let i = 0; i < addrHex.length; i++) {
    checksumAddr += parseInt(addrHash[i], 16) >= 8 ? addrHex[i].toUpperCase() : addrHex[i];
  }
  return checksumAddr;
}

function deriveEthAddress(master: ReturnType<typeof HDKey.fromMasterSeed>, change: number, index: number) {
  const path = `m/44'/60'/0'/${change}/${index}`;
  const child = master.derive(path);
  if (!child.publicKey || !child.privateKey) throw new Error("Dérivation indisponible");
  return { path, address: pubKeyToEthAddress(child.publicKey), publicKey: child.publicKey, privateKey: child.privateKey };
}

async function loadMaster(seedEncrypted: string) {
  const mnemonic = await decryptAES(seedEncrypted);
  const seed = await bip39.mnemonicToSeed(mnemonic);
  return { mnemonic, master: HDKey.fromMasterSeed(seed) };
}

export function validateEthDerivationIndex(value: unknown = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value >= 2147483648) throw new Error("Index de dérivation invalide");
  return value;
}

// Public addresses only (never keys), keyed by a hash of the encrypted seed.
const addressCache = new Map<string, string[]>();
async function seedKey(seedEncrypted: string) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seedEncrypted))));
}
async function derivedAddresses(seedEncrypted: string, count: number, master?: HDKey) {
  const key = await seedKey(seedEncrypted);
  const cached = addressCache.get(key) ?? [];
  if (cached.length >= count) return cached.slice(0, count);
  const m = master ?? (await loadMaster(seedEncrypted)).master;
  for (let index = cached.length; index < count; index++) cached.push(deriveEthAddress(m, 0, index).address);
  addressCache.set(key, cached);
  if (addressCache.size > 8) addressCache.delete(addressCache.keys().next().value!);
  return cached.slice(0, count);
}

async function discoverSources(db: Any, w: Any, master?: HDKey) {
  const invoices: Any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from("eth_invoices").select("eth_address, derivation_index, status, txid, eth_amount, amount_eur, confirmed_at, confirmations").order("id").range(offset, offset + 999);
    if (error) throw new Error("Lecture des adresses de factures impossible");
    invoices.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const maxInvoiceIndex = invoices.reduce((max, inv) => Math.max(max, validateEthDerivationIndex(Number(inv.derivation_index ?? 0))), 0);
  const count = Math.max(5, validateEthDerivationIndex(Number(w.next_derivation_index ?? 1)) + 20, maxInvoiceIndex + 1);
  // Fail explicitly instead of silently truncating a corrupted or impractical scan.
  if (count > 10000) throw new Error("Découverte trop volumineuse : audit des index requis");
  const set = new Map<string, { index: number | null; address: string }>();
  const derived = await derivedAddresses(w.seed_encrypted, count, master);
  derived.forEach((address, index) => set.set(address.toLowerCase(), { index, address }));
  for (const inv of invoices) {
    const address = String(inv.eth_address || "");
    if (!ethers.isAddress(address)) throw new Error("Adresse de facture invalide");
    if (!set.has(address.toLowerCase())) set.set(address.toLowerCase(), { index: null, address });
  }
  return { sources: [...set.values()], invoices, maxInvoiceIndex };
}

export async function handleEthWallet(body: Record<string, Any>) {
  if (body.action === "estimate_withdraw") {
    const network = ethNetwork(body.chain_id ?? 1);
    const controller = new AbortController();
    const budget: PreparationBudget = { deadline: Date.now() + ETH_ESTIMATE_BUDGET_MS, signal: controller.signal, unread: 0 };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        budget.provider?.destroy();
        reject(new Error(`${network.network} : estimation interrompue après 20 s ; ${budget.unread} adresse(s) non lue(s). Réessayez.`));
      }, ETH_ESTIMATE_BUDGET_MS);
    });
    try { return await Promise.race([handleEthWalletUnlocked(body, budget), timeout]); }
    catch (error) {
      if (error instanceof Error && /timeout|TIMEOUT|request\.send|Délai de préparation/.test(error.message))
        throw new Error(`${network.network} : délai de préparation dépassé ; ${budget.unread} adresse(s) non lue(s). Réessayez.`);
      throw error;
    }
    finally { clearTimeout(timer); controller.abort(); budget.provider?.destroy(); }
  }
  if (body.action === "withdraw") {
    const db = supabaseAdmin as Any;
    const { data: claimed, error } = await db.rpc("automation_lease_claim", { p_name: "wallet-eth-withdraw", p_seconds: 600 });
    if (error || !claimed) throw new Error("Un retrait est déjà en cours ou le verrou est indisponible");
    try { return await handleEthWalletUnlocked(body); }
    finally { await db.rpc("automation_lease_release", { p_name: "wallet-eth-withdraw" }); }
  }
  return handleEthWalletUnlocked(body);
}

async function handleEthWalletUnlocked(body: Record<string, Any>, budget?: PreparationBudget) {
  const supabase = supabaseAdmin as Any;
  const admin = await requireAdmin(body.session_token);
  const action = String(body.action || "");
  const network = ethNetwork(Object.prototype.hasOwnProperty.call(body, "chain_id") ? body.chain_id : 1);
  const metadata = { chain_id: network.chain_id, network: network.network, recovery_shared_across_networks: true, recovery_password_required: true };

  if (action === "get_wallet") {
    const { data: w } = await supabase.from("ethereum_wallet").select("*").eq("id", 1).maybeSingle();
    if (!w || !w.seed_encrypted) return { success: true, ...metadata, wallet: null };
    return {
      success: true,
      ...metadata,
      wallet: { address: w.address, public_key: w.public_key, has_seed: !!w.seed_encrypted, created_at: w.created_at },
    };
  }

  if (action === "generate_wallet") {
    const { data: existing } = await supabase.from("ethereum_wallet").select("id").eq("id", 1).maybeSingle();
    if (existing?.id) return fail("Un wallet ETH existe déjà. Supprimez-le d'abord.");

    const mnemonic = bip39.generateMnemonic(256);
    const seed = await bip39.mnemonicToSeed(mnemonic);
    const derived = deriveEthAddress(HDKey.fromMasterSeed(seed), 0, 0);
    const privateKeyHex = bytesToHex(derived.privateKey);
    const publicKeyHex = bytesToHex(derived.publicKey);

    await supabase.from("ethereum_wallet").upsert({
      id: 1,
      seed_encrypted: await encryptAES(mnemonic),
      private_key_encrypted: await encryptAES(privateKeyHex),
      public_key: publicKeyHex,
      address: derived.address,
      updated_at: new Date().toISOString(),
    });

    return { success: true, wallet: { mnemonic, private_key: privateKeyHex, public_key: publicKeyHex, address: derived.address } };
  }

  if (action === "reveal_seed") {
    await verifyShopPassword(supabase, admin.id, body.admin_password ?? body.password);
    const index = validateEthDerivationIndex(Object.prototype.hasOwnProperty.call(body, "derivation_index") ? body.derivation_index : 0);
    const { data: w, error } = await supabase.from("ethereum_wallet").select("seed_encrypted").eq("id", 1).maybeSingle();
    if (error || !w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { mnemonic, master } = await loadMaster(w.seed_encrypted);
    const d = deriveEthAddress(master, 0, index);
    return { success: true, ...metadata, secrets: { mnemonic, private_key: bytesToHex(d.privateKey), public_key: bytesToHex(d.publicKey), address: d.address, derivation_index: index, derivation_path: d.path } };
  }

  if (action === "list_addresses") {
    const addrCount = Math.min(Math.max(Number(body.count) || 20, 1), 100);
    const { data: w } = await supabase.from("ethereum_wallet").select("seed_encrypted").eq("id", 1).maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);

    const addresses = Array.from({ length: addrCount }, (_, i) => {
      const recv = deriveEthAddress(master, 0, i);
      return { index: i, path: recv.path, address: recv.address, type: "receiving" };
    });
    return { success: true, addresses };
  }

  if (action === "list_transactions") {
    const cache = txCache.get(network.chain_id);
    if (!body.force_refresh && !body.no_cache && cache && Date.now() - cache.ts < 10000) return { success: true, ...cache.data, cached: true };
    const { data: w, error } = await supabase.from("ethereum_wallet").select("seed_encrypted, next_derivation_index").eq("id", 1).maybeSingle();
    if (error || !w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);
    const { sources, invoices } = await discoverSources(supabase, w, master);
    const ourSet = new Set(sources.map(s => s.address.toLowerCase()));
    const allTxs = new Map<string, Any>();
    const failed: string[] = [];
    const errors: string[] = [];
    const provider = await verifiedEthProvider(network.chain_id);
    let cursor = 0;
    await Promise.all(Array.from({ length: 5 }, async () => {
      while (cursor < sources.length) {
        const source = sources[cursor++];
        try {
          const res = await fetch(`${network.explorer}/addresses/${source.address}/transactions`, { headers: ETH_BLOCKSCOUT_HEADERS, signal: AbortSignal.timeout(10000) });
          if (!res.ok) throw new Error("explorer unavailable");
          const data = await res.json();
          if (!Array.isArray(data.items)) throw new Error("invalid explorer data");
          for (const tx of data.items) {
            if (allTxs.has(tx.hash)) continue;
            // Explorer response alone is not sufficient to label a transaction rpc_verified.
            await assertEthNetwork(provider, network.chain_id);
            const verified = await provider.getTransaction(tx.hash);
            if (!verified) continue;
            const fromUs = ourSet.has(verified.from.toLowerCase());
            const toUs = ourSet.has((verified.to || "").toLowerCase());
            allTxs.set(tx.hash, { ...metadata, txid: tx.hash, confirmed: tx.status === "ok", confirmations: tx.confirmations || 0, block_height: tx.block || 0,
              block_time: tx.timestamp ? Math.floor(new Date(tx.timestamp).getTime() / 1000) : null,
              fee: tx.fee?.value ? Number(BigInt(tx.fee.value)) / 1e18 : null,
              value_wei: verified.value.toString(), value_eth: ethers.formatEther(verified.value), type: fromUs ? "outgoing" : "incoming",
              address: toUs ? verified.to : verified.from, internal_transfer: fromUs && toUs, history_source: "rpc_verified", amount_source: "transaction" });
          }
        } catch { failed.push(source.address); errors.push("Historique incomplet pour une adresse"); }
      }
    }));
    // Confirmed invoice amount may be an internal contract transfer, unlike external transaction.value.
    for (const invoice of invoices.filter(i => i.status === "confirmed" && i.txid)) {
      try {
        const receipt = await provider.getTransactionReceipt(invoice.txid);
        if (!receipt || receipt.status !== 1) continue; // Do not assign a global invoice to a network without proof.
        const known = allTxs.get(invoice.txid);
        allTxs.set(invoice.txid, { ...known, ...metadata, txid: invoice.txid, confirmed: true, confirmations: invoice.confirmations,
          block_time: invoice.confirmed_at ? Math.floor(new Date(invoice.confirmed_at).getTime() / 1000) : null,
          value_wei: ethers.parseEther(String(invoice.eth_amount)).toString(), value_eth: String(invoice.eth_amount), type: known?.type || "incoming",
          address: invoice.eth_address, history_source: "reconciled_invoice", amount_source: "confirmed_invoice", internal_transfer: known?.internal_transfer || known?.value_wei === "0" });
      } catch { errors.push("Rapprochement réseau d’une facture indisponible"); }
    }
    const payload = { ...metadata, transactions: [...allTxs.values()].sort((a, b) => (b.block_time || 0) - (a.block_time || 0)), partial: failed.length > 0 || errors.length > 0, failed_addresses: failed, errors, history_limited: true };
    if (!payload.partial) txCache.set(network.chain_id, { ts: Date.now(), data: payload });
    return { success: true, ...payload };
  }

  if (action === "list_site_invoices") {
    const { data: invoices } = await supabase
      .from("eth_invoices")
      .select("id, user_id, amount_eur, eth_amount, eth_address, status, created_at, confirmed_at, txid, confirmations, derivation_index")
      .order("created_at", { ascending: false })
      .limit(100);
    if (!invoices || invoices.length === 0) return { success: true, invoices: [] };

    const userIds = [...new Set(invoices.map((i: Any) => i.user_id))];
    const { data: users } = await supabase.from("app_users").select("id, username, grade").in("id", userIds);
    const userMap = new Map((users || []).map((u: Any) => [u.id, u]));
    const enriched = invoices.map((inv: Any) => {
      const u = userMap.get(inv.user_id) as Any;
      return { ...inv, username: u?.username || "Inconnu", user_grade: u?.grade || "membre" };
    });
    return { success: true, invoices: enriched };
  }

  if (action === "get_balance") {
    const cache = balanceCache.get(network.chain_id);
    if (!body.force_refresh && !body.no_cache && cache && Date.now() - cache.ts < 10000) return { success: true, ...metadata, balance: { ...cache.data, cached: true } };
    const { data: w, error } = await supabase.from("ethereum_wallet").select("seed_encrypted, next_derivation_index").eq("id", 1).maybeSingle();
    if (error || !w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { sources, maxInvoiceIndex } = await discoverSources(supabase, w);
    const addresses = sources.map(s => s.address);
    const { getCryptoEurRate } = await import("./crypto-rate-sources.server");
    const rate = await getCryptoEurRate("eth");
    const read = async (id: number) => {
      const n = ethNetwork(id);
      const { balances, errors } = await ethGetBalances(addresses, id);
      rememberBalances(id, balances);
      const failed = addresses.filter(a => balances.get(a) == null);
      const total = addresses.reduce((sum, a) => sum + (balances.get(a) ?? 0n), 0n);
      const unknown = failed.length === addresses.length;
      return { chain_id: id, network: n.network, total_wei: unknown ? null : total.toString(), total_eth: unknown ? null : ethers.formatEther(total), total_eur: unknown || rate <= 0 ? null : Number((Number(ethers.formatEther(total)) * rate).toFixed(2)),
        scanned_addresses: addresses, scanned_count: addresses.length, failed_addresses: failed, partial: failed.length > 0, errors, eth_eur_rate: rate > 0 ? rate : null, max_invoice_index: maxInvoiceIndex };
    };
    const [selected, other] = await Promise.all([read(network.chain_id), read(network.chain_id === 1 ? 8453 : 1)]);
    const balance = { ...selected, other_network_balances: [other] };
    if (!selected.partial && !other.partial) balanceCache.set(network.chain_id, { ts: Date.now(), data: balance });
    return { success: true, ...metadata, balance };
  }

  if (action === "estimate_withdraw" || action === "withdraw") {
    // Validate explicit amount before reading funds; invalid input never becomes a sweep.
    const requested = parseRequestedWei(body);
    const destination = String(body.destination || "").trim();
    const authorization = action === "withdraw" ? await authorizeWalletWithdrawal(supabase, admin.id, body) : null;
    const { data: w, error } = await supabase.from("ethereum_wallet").select("seed_encrypted, next_derivation_index").eq("id", 1).maybeSingle();
    if (error || !w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const discovered = await discoverSources(supabase, w);
    checkBudget(budget);
    const hints = balanceOrderHints.get(network.chain_id);
    const ordered = requested === undefined ? discovered.sources : [...discovered.sources].sort((a, b) => {
      const x = hints?.get(a.address) ?? 0n, y = hints?.get(b.address) ?? 0n;
      return x === y ? 0 : x > y ? -1 : 1;
    });
    const addresses = ordered.map(s => s.address);
    if (budget) budget.unread = addresses.length;
    const rpc = lightEthClient(network.chain_id, { signal: budget?.signal });
    // One batched call: chain id + gas price + destination code.
    if (!ethers.isAddress(destination) || destination.toLowerCase() === ethers.ZeroAddress || addresses.some(a => a.toLowerCase() === destination.toLowerCase()))
      throw new Error("Destination invalide, nulle ou interne au portefeuille");
    let gasHex: unknown, code: unknown;
    try { [gasHex, code] = await rpc.batch([{ method: "eth_gasPrice", params: [] }, { method: "eth_getCode", params: [destination, "pending"] }]); }
    catch { throw new Error(`${network.network} : fournisseurs réseau injoignables (frais et destination non vérifiés). Réessayez.`); }
    if (code !== "0x") throw new Error("Destination contrat non prise en charge");
    const readGas = typeof gasHex === "string" && /^0x[0-9a-f]+$/i.test(gasHex) ? BigInt(gasHex) : 0n;
    if (readGas <= 0n) throw new Error("Frais réseau illisibles");
    // On withdraw, reuse the accepted estimate's signed gas price while it still covers the network price,
    // so the plan reproduces exactly instead of drifting every block.
    const acceptedGas = action === "withdraw" && typeof body.estimate?.gas_price_wei === "string" && /^[0-9]+$/.test(body.estimate.gas_price_wei) ? BigInt(body.estimate.gas_price_wei) : 0n;
    if (acceptedGas > 0n && acceptedGas < readGas) throw new Error("Frais réseau en hausse depuis l’estimation : nouvelle estimation requise");
    const gasPrice = acceptedGas > 0n && acceptedGas <= boostGasPrice(readGas) * 2n ? acceptedGas : boostGasPrice(readGas);
    checkBudget(budget);
    const prepared = new Map<string, EthSource>();
    const prepareRead = async (balances: Map<string, bigint | null>) => {
      checkBudget(budget);
      rememberBalances(network.chain_id, balances);
      if (budget) budget.unread = addresses.filter(a => balances.get(a) == null).length;
      const fresh = ordered.filter(s => balances.get(s.address) != null && !prepared.has(s.address));
      const funded: typeof fresh = [];
      for (const source of fresh) {
        const balance = balances.get(source.address)!;
        if (source.index === null && balance > 0n) throw new Error("Fonds sur une adresse non dérivable : récupération manuelle requise");
        if (balance === 0n) prepared.set(source.address, { ...source, balance, fees: 0n, nonce: 0 });
        else funded.push(source);
      }
      if (funded.length) {
        let nonces: unknown[];
        try { nonces = await rpc.batch(funded.map(s => ({ method: "eth_getTransactionCount", params: [s.address, "pending"] }))); }
        catch { throw new Error(`${network.network} : compteurs de transactions illisibles. Réessayez.`); }
        for (let i = 0; i < funded.length; i++) {
          const source = funded[i], balance = balances.get(source.address)!;
          const raw = nonces[i];
          if (typeof raw !== "string" || !/^0x[0-9a-f]+$/i.test(raw)) throw new Error("Compteur de transactions invalide");
          const nonce = Number(BigInt(raw));
          checkBudget(budget);
          const fees = await reserveEthFees(rpc, network.chain_id, destination, balance, nonce, gasPrice);
          prepared.set(source.address, { ...source, balance, fees, nonce });
        }
      }
      const available = [...prepared.values()].reduce((sum, s) => sum + (s.index !== null && s.balance !== null && s.balance > s.fees ? s.balance - s.fees : 0n), 0n);
      return requested !== undefined && available >= requested;
    };
    const { balances, errors: readErrors } = await ethGetBalances(addresses, network.chain_id, {
      deadline: budget?.deadline, signal: budget?.signal, onBatch: prepareRead,
    });
    await prepareRead(balances);
    const sources = ordered.flatMap(s => { const read = prepared.get(s.address); return read ? [read] : []; });
    const unread = addresses.filter(a => balances.get(a) == null).length;
    const available = sources.reduce((sum, s) => sum + (s.balance !== null && s.balance > s.fees && s.index !== null ? s.balance - s.fees : 0n), 0n);
    if (unread && (requested === undefined || available < requested))
      throw new Error(`${network.network} : ${unread} adresse(s) non lue(s) ; ${requested === undefined ? "Tout retirer refusé" : "fonds relus insuffisants pour le retrait partiel"}${readErrors.length ? ` (${[...new Set(readErrors)].slice(0, 3).join(", ")})` : ""}. Réessayez.`);
    let keepWei = 0n, ethEurRate: number | null = null;
    if (requested === undefined) {
      const { getCryptoEurRate } = await import("./crypto-rate-sources.server");
      const rate = await getCryptoEurRate("eth");
      if (!(rate > 0)) throw new Error("Cours ETH/EUR indisponible : réserve de 1 centime non calculable. Réessayez.");
      ethEurRate = rate;
      // ceil(0.01 € / rate) in wei, computed on integer micro-euros to avoid float drift.
      const microRate = BigInt(Math.round(rate * 1_000_000));
      keepWei = (10_000n * 10n ** 18n + microRate - 1n) / microRate;
      // Reuse the accepted reserve (rate moves between estimate and confirmation) within ±50 %.
      const acceptedKeep = action === "withdraw" && typeof body.estimate?.kept_wei === "string" && /^[0-9]+$/.test(body.estimate.kept_wei) ? BigInt(body.estimate.kept_wei) : -1n;
      if (acceptedKeep * 2n >= keepWei && acceptedKeep <= keepWei * 3n / 2n) keepWei = acceptedKeep;
    }
    const plan = planEthWithdrawal(sources, requested, keepWei);
    if (!plan.sources.length) return fail("Aucun solde envoyable après frais");
    const estimate = { ...metadata, destination, requested_amount_wei: requested?.toString() ?? null,
      total_sendable_wei: plan.total.toString(), total_sendable_eth: ethers.formatEther(plan.total), total_fees_wei: plan.fees.toString(), total_fees_eth: ethers.formatEther(plan.fees),
      gas_price_gwei: ethers.formatUnits(gasPrice, "gwei"), gas_price_wei: gasPrice.toString(), network_gas_price_gwei: ethers.formatUnits(readGas, "gwei"), tx_count: plan.sources.length,
      kept_wei: plan.kept.toString(), kept_eth: ethers.formatEther(plan.kept), kept_eur: plan.kept > 0n ? 0.01 : 0, eth_eur_rate: ethEurRate,
      skipped_sources: plan.skipped, skipped_count: plan.skipped.length,
      sources: plan.sources.map(s => ({ index: s.index, address: s.address, balance_wei: s.balance.toString(), balance_eth: ethers.formatEther(s.balance), sendable_wei: s.amount.toString(), sendable_eth: ethers.formatEther(s.amount), fees_reserved_wei: s.fees.toString(), nonce: s.nonce })) };
    if (action === "estimate_withdraw") return { success: true, ...metadata, estimate };
    if (body.estimate !== undefined) {
      const accepted = body.estimate;
      if (!accepted || typeof accepted !== "object" || accepted.chain_id !== estimate.chain_id ||
          String(accepted.destination).toLowerCase() !== destination.toLowerCase() || accepted.requested_amount_wei !== estimate.requested_amount_wei ||
          accepted.total_sendable_wei !== estimate.total_sendable_wei || !Array.isArray(accepted.sources) || accepted.sources.length !== estimate.sources.length ||
          estimate.sources.some((source, i) => {
            const previous = accepted.sources[i];
            return !previous || previous.address !== source.address || previous.balance_wei !== source.balance_wei || previous.nonce !== source.nonce ||
              previous.sendable_wei !== source.sendable_wei || previous.fees_reserved_wei !== source.fees_reserved_wei;
          })) throw new Error("Estimation modifiée : nouvelle estimation et confirmation requises");
    }
    const { master } = await loadMaster(w.seed_encrypted);
    const provider = await verifiedEthProvider(network.chain_id, 10_000);
    const recordId = crypto.randomUUID();
    const { data: adminInfo } = await supabase.from("app_users").select("username").eq("id", admin.id).maybeSingle();
    const { data: recent, error: historyReadError } = await supabase.from("eth_withdrawals").select("results").order("created_at", { ascending: false }).limit(100);
    if (historyReadError) throw new Error("Historique indisponible : retrait refusé");
    for (const row of recent || []) {
      for (const intent of row.results || []) {
        if (Number(intent.chain_id ?? 1) !== network.chain_id || intent.status !== "uncertain") continue;
        if (!/^0x[0-9a-f]{64}$/i.test(intent.expected_txid ?? "")) throw new Error("Soumission antérieure non résolue");
        const receipt = await provider.getTransactionReceipt(intent.expected_txid);
        if (!receipt) throw new Error("Soumission antérieure incertaine ou en attente : vérifier l’historique avant un nouveau retrait");
      }
    }
    const recordedResults: Record<string, unknown>[] = [];
    let recordedTotal = 0n;
    const persist = async (results: Record<string, unknown>[], total: bigint) => {
      const { error } = await supabase.from("eth_withdrawals").upsert({ id: recordId, admin_user_id: authorization?.admin_user_id ?? admin.id, admin_username: adminInfo?.username ?? "admin",
        destination, total_sent_eth: ethers.formatEther(total), tx_count: results.length, success_count: results.filter(r => r.txid).length,
        results: results.map(r => ({ ...r, ...metadata, confirmed_by: authorization?.confirmed_by, requested_amount_wei: requested?.toString() ?? null })) });
      if (error) throw new Error("Historique de soumission non enregistré : vérifier avant nouvelle tentative");
    };
    await persist([], 0n); // Verify durable history is writable before any signature.
    const executed = await executeEthPlan(plan.sources, {
      check: async source => {
        await requireAdmin(body.session_token);
        await authorizeWalletWithdrawal(supabase, admin.id, body);
        // One batched read (chain id verified): pending balance, nonce, network gas price, destination code.
        const [balHex, nonceHex, gasNow, codeNow] = await rpc.batch([
          { method: "eth_getBalance", params: [source.address, "pending"] }, { method: "eth_getTransactionCount", params: [source.address, "pending"] },
          { method: "eth_gasPrice", params: [] }, { method: "eth_getCode", params: [destination, "pending"] }]);
        const hex = (v: unknown) => { if (typeof v !== "string" || !/^0x[0-9a-f]+$/i.test(v)) throw new Error(`${network.network} : relecture invalide ; signature refusée`); return BigInt(v); };
        if (codeNow !== "0x") throw new Error("Destination contrat non prise en charge");
        const balance = hex(balHex), nonce = Number(hex(nonceHex));
        if (hex(gasNow) > gasPrice) throw new Error("Frais réseau en hausse : nouvelle estimation requise");
        const fees = await reserveEthFees(rpc, network.chain_id, destination, source.amount, nonce, gasPrice);
        assertEthSourceUnchanged(source, balance, nonce, fees);
        if (balance < source.amount + fees) throw new Error("Solde insuffisant pour montant + frais");
        if (plan.sources.reduce((sum, s) => sum + s.amount, 0n) !== (requested ?? plan.total)) throw new Error("Plan incohérent");
      },
      submit: async source => {
        if (source.index === null) throw new Error("Source non dérivable");
        const derived = deriveEthAddress(master, 0, source.index);
        const wallet = new ethers.Wallet(bytesToHex(derived.privateKey), provider);
        const raw = await wallet.signTransaction({ to: destination, value: source.amount, gasLimit: ETH_GAS, gasPrice, nonce: source.nonce, chainId: network.chain_id, type: 0 });
        const expectedTxid = ethers.keccak256(raw);
        const intent = { index: source.index, address: source.address, amount_wei: source.amount.toString(), expected_txid: expectedTxid, status: "uncertain" };
        await persist([...recordedResults, intent], recordedTotal);
        try {
          const sent = await provider.broadcastTransaction(raw);
          if (sent.hash !== expectedTxid) throw new Error("Soumission incertaine");
          return sent.hash;
        } catch { throw new Error("Soumission incertaine"); }
      },
      record: async (results, total) => {
        balanceCache.clear(); txCache.clear();
        // On uncertainty retain the durable intent/hash, rather than overwriting it with an anonymous error.
        if (results.some(r => r.error)) return;
        recordedResults.splice(0, recordedResults.length, ...results);
        recordedTotal = total;
        await persist(results, total);
      },
    });
    balanceCache.clear(); txCache.clear();
    return { success: executed.success_count > 0, ...metadata, withdraw: { ...metadata, destination, requested_amount_wei: requested?.toString() ?? null,
      total_sent_wei: executed.total.toString(), total_sent_eth: ethers.formatEther(executed.total), planned_tx_count: plan.sources.length, tx_count: executed.results.length,
      success_count: executed.success_count, partial: executed.partial, results: executed.results.map(r => ({ ...r, ...metadata })),
      ...(executed.partial ? { warning: "Vérifier l’historique avant toute nouvelle tentative ; aucun reliquat envoyé automatiquement" } : {}) } };
  }

  if (action === "list_withdrawals") {
    const { data: history } = await supabase
      .from("eth_withdrawals")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    const withdrawals = (history || []).map((row: Any) => {
      const id = row.chain_id ?? row.results?.[0]?.chain_id ?? 1;
      return { ...row, chain_id: Number(id), network: Number(id) === 8453 ? "Base" : "Ethereum" };
    }).filter((row: Any) => row.chain_id === network.chain_id);
    return { success: true, ...metadata, withdrawals };
  }

  if (action === "delete_wallet") {
    await supabase.from("ethereum_wallet").delete().eq("id", 1);
    balanceCache.clear(); txCache.clear();
    balanceOrderHints.clear();
    return { success: true };
  }

  return fail("Action inconnue");
}
