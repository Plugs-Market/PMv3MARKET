/**
 * Wallet Ethereum (portage fidèle de l'edge function `admin-eth-wallet`).
 * Dérivation BIP44 m/44'/60'/0'/change/index, scan Blockscout, retrait via ethers.
 */
import * as bip39 from "bip39";
import { HDKey } from "@scure/bip32";
import { keccak_256 } from "@noble/hashes/sha3";
import { bytesToHex } from "@noble/hashes/utils";
import bcrypt from "bcryptjs";
import { ethers } from "ethers";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { decryptAES, encryptAES } from "@/lib/crypto/aes.server";

type Any = any;

const ETH_API = "https://eth.blockscout.com/api/v2";
const ETH_BLOCKSCOUT_HEADERS = {
  Accept: "application/json",
  "User-Agent": "PlugsMarket/2.43 ETH wallet scanner",
};
const ETH_RPC = "https://ethereum-rpc.publicnode.com";

let _balanceCache: { ts: number; data: Any } | null = null;
let _txCache: { ts: number; data: Any } | null = null;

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
  return { path, address: pubKeyToEthAddress(child.publicKey!), publicKey: child.publicKey!, privateKey: child.privateKey! };
}

async function loadMaster(seedEncrypted: string) {
  const mnemonic = await decryptAES(seedEncrypted);
  const seed = await bip39.mnemonicToSeed(mnemonic);
  return { mnemonic, master: HDKey.fromMasterSeed(seed) };
}

export async function handleEthWallet(body: Record<string, Any>) {
  const supabase = supabaseAdmin as Any;
  const admin = await requireAdmin(body.session_token);
  const action = String(body.action || "");

  if (action === "get_wallet") {
    const { data: w } = await supabase.from("ethereum_wallet").select("*").eq("id", 1).maybeSingle();
    if (!w || !w.seed_encrypted) return { success: true, wallet: null };
    return {
      success: true,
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
    const { data: w } = await supabase
      .from("ethereum_wallet")
      .select("seed_encrypted, private_key_encrypted, public_key, address")
      .eq("id", 1)
      .maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    return {
      success: true,
      secrets: {
        mnemonic: await decryptAES(w.seed_encrypted),
        private_key: await decryptAES(w.private_key_encrypted!),
        public_key: w.public_key,
        address: w.address,
      },
    };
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
    const force = !!body.force_refresh;
    const now = Date.now();
    if (!force && _txCache && now - _txCache.ts < 10_000) return { success: true, ..._txCache.data, cached: true };

    const { data: w } = await supabase
      .from("ethereum_wallet")
      .select("seed_encrypted, address, next_derivation_index")
      .eq("id", 1)
      .maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);

    const scanCount = Math.max(5, (w.next_derivation_index || 1) + 20);
    const allAddresses = Array.from({ length: scanCount }, (_, i) => deriveEthAddress(master, 0, i).address);
    const ourSet = new Set(allAddresses.map((a) => a.toLowerCase()));

    const allTxs: Any[] = [];
    const seenTxids = new Set<string>();
    let cursor = 0;
    const worker = async () => {
      for (;;) {
        const i = cursor++;
        if (i >= allAddresses.length) return;
        const addr = allAddresses[i];
        try {
          const res = await fetch(`${ETH_API}/addresses/${addr}/transactions`, { headers: ETH_BLOCKSCOUT_HEADERS });
          if (!res.ok) continue;
          const data = await res.json();
          for (const tx of data.items || []) {
            if (seenTxids.has(tx.hash)) continue;
            seenTxids.add(tx.hash);
            const fromUs = ourSet.has(tx.from?.hash?.toLowerCase() || "");
            const toUs = ourSet.has(tx.to?.hash?.toLowerCase() || "");
            const valueWei = BigInt(tx.value || "0");
            allTxs.push({
              txid: tx.hash,
              confirmed: tx.status === "ok",
              confirmations: tx.confirmations || 0,
              block_height: tx.block || 0,
              block_time: tx.timestamp ? Math.floor(new Date(tx.timestamp).getTime() / 1000) : null,
              fee: tx.fee?.value ? Number(BigInt(tx.fee.value)) / 1e18 : 0,
              value_wei: valueWei.toString(),
              value_eth: (Number(valueWei) / 1e18).toFixed(8),
              type: fromUs ? "outgoing" : "incoming",
              address: toUs ? tx.to?.hash : tx.from?.hash,
            });
          }
        } catch { /* ignore */ }
      }
    };
    await Promise.all(Array.from({ length: 10 }, () => worker()));

    allTxs.sort((a, b) => (b.block_time || Infinity) - (a.block_time || Infinity));
    const payload = { transactions: allTxs };
    _txCache = { ts: now, data: payload };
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
    const force = !!body.force_refresh;
    const now = Date.now();
    if (!force && _balanceCache && now - _balanceCache.ts < 10_000) {
      return { success: true, balance: { ..._balanceCache.data, cached: true } };
    }

    const { data: w } = await supabase
      .from("ethereum_wallet")
      .select("seed_encrypted, address, next_derivation_index")
      .eq("id", 1)
      .maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);

    // 4.101.0 — ensemble scanné : 0..max(index des factures) + adresses des factures ouvertes.
    const { data: invs } = await supabase
      .from("eth_invoices")
      .select("eth_address, derivation_index, status")
      .limit(5000);
    const maxInvIdx = Math.max(0, ...((invs || []).map((i: Any) => Number(i.derivation_index) || 0)));
    const scanCount = Math.max(5, (w.next_derivation_index || 1) + 20, maxInvIdx + 1);
    const set = new Map<string, string>();
    for (let i = 0; i < scanCount; i++) {
      const a = deriveEthAddress(master, 0, i).address;
      set.set(a.toLowerCase(), a);
    }
    for (const inv of invs || []) {
      if (inv.eth_address && !["expired", "confirmed"].includes(inv.status)) set.set(String(inv.eth_address).toLowerCase(), inv.eth_address);
    }
    const allAddresses = [...set.values()];

    const { ethGetBalances } = await import("./chain-read.server");
    const { getCryptoEurRate } = await import("./crypto-rate-sources.server");
    const [{ balances, errors }, rate] = await Promise.all([ethGetBalances(allAddresses), getCryptoEurRate("eth")]);

    let totalWei = BigInt(0);
    const failed: string[] = [];
    for (const a of allAddresses) {
      const b = balances.get(a);
      if (b == null) failed.push(a);
      else totalWei += b;
    }
    const ethEurRate = rate > 0 ? rate : null;
    const totalEth = Number(totalWei) / 1e18;
    const balanceData = {
      total_wei: totalWei.toString(),
      total_eth: totalEth.toFixed(8),
      eth_eur_rate: ethEurRate,
      total_eur: ethEurRate ? parseFloat((totalEth * ethEurRate).toFixed(2)) : null,
      scanned_addresses: allAddresses,
      scanned_count: allAddresses.length,
      max_invoice_index: maxInvIdx,
      failed_addresses: failed,
      partial: failed.length > 0,
      errors,
    };
    if (!balanceData.partial) _balanceCache = { ts: now, data: balanceData };
    return { success: true, balance: balanceData };
  }

  if (action === "estimate_withdraw" || action === "withdraw") {
    const destination = String(body.destination || "").trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(destination)) return fail("Adresse de destination invalide");

    if (action === "withdraw") {
      const password = String(body.password || "");
      if (!password) return fail("Mot de passe requis");
      const { data: adminRow } = await supabase.from("app_users").select("password_hash").eq("id", admin.id).maybeSingle();
      if (!adminRow?.password_hash) return fail("Compte introuvable");
      const valid = await bcrypt.compare(password, adminRow.password_hash);
      if (!valid) return fail("Mot de passe incorrect");
    }

    const { data: w } = await supabase
      .from("ethereum_wallet")
      .select("seed_encrypted, next_derivation_index")
      .eq("id", 1)
      .maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);

    const scanCount = Math.max(5, (w.next_derivation_index || 1) + 20);
    const provider = new ethers.JsonRpcProvider(ETH_RPC);
    const feeData = await provider.getFeeData();
    const gasPrice = feeData.gasPrice ?? BigInt(0);
    if (gasPrice === BigInt(0)) return fail("Impossible de récupérer le gas price");

    const GAS_LIMIT = BigInt(21000);
    const gasCost = gasPrice * GAS_LIMIT;

    const sources: Array<{ index: number; address: string; balance_wei: string; sendable_wei: string; private_key: string }> = [];
    let totalSendable = BigInt(0);
    const destLower = destination.toLowerCase();
    for (let i = 0; i < scanCount; i++) {
      const d = deriveEthAddress(master, 0, i);
      if (d.address.toLowerCase() === destLower) continue; // ne jamais s'envoyer à soi-même
      const balanceWei = await provider.getBalance(d.address);
      if (balanceWei <= gasCost) continue;

      const sendable = balanceWei - gasCost;
      sources.push({
        index: i,
        address: d.address,
        balance_wei: balanceWei.toString(),
        sendable_wei: sendable.toString(),
        private_key: bytesToHex(d.privateKey),
      });
      totalSendable += sendable;
    }

    if (action === "estimate_withdraw") {
      return {
        success: true,
        estimate: {
          destination,
          gas_price_gwei: Number(gasPrice) / 1e9,
          gas_cost_eth_per_tx: Number(gasCost) / 1e18,
          sources: sources.map((s) => ({
            index: s.index,
            address: s.address,
            balance_eth: (Number(BigInt(s.balance_wei)) / 1e18).toFixed(8),
            sendable_eth: (Number(BigInt(s.sendable_wei)) / 1e18).toFixed(8),
          })),
          total_sendable_eth: (Number(totalSendable) / 1e18).toFixed(8),
          tx_count: sources.length,
        },
      };
    }

    if (sources.length === 0) return fail("Aucune adresse avec un solde suffisant pour couvrir les frais de gaz");

    const chainId = BigInt(1);
    const results: Array<{ index: number; address: string; txid?: string; error?: string; amount_eth?: string }> = [];
    for (const s of sources) {
      try {
        const wallet = new ethers.Wallet(s.private_key, provider);
        const nonce = await provider.getTransactionCount(s.address, "pending");
        const sent = await wallet.sendTransaction({
          to: destination,
          value: BigInt(s.sendable_wei),
          gasLimit: GAS_LIMIT,
          gasPrice,
          nonce,
          chainId,
          type: 0,
        });
        results.push({
          index: s.index,
          address: s.address,
          txid: sent.hash,
          amount_eth: (Number(BigInt(s.sendable_wei)) / 1e18).toFixed(8),
        });
      } catch (e) {
        results.push({ index: s.index, address: s.address, error: (e as Error).message });
      }
    }

    const successCount = results.filter((r) => r.txid).length;
    const totalSentEth = (Number(totalSendable) / 1e18).toFixed(8);

    try {
      const { data: adminInfo } = await supabase.from("app_users").select("username").eq("id", admin.id).maybeSingle();
      await supabase.from("eth_withdrawals").insert({
        admin_user_id: admin.id,
        admin_username: adminInfo?.username || null,
        destination,
        total_sent_eth: totalSentEth,
        tx_count: results.length,
        success_count: successCount,
        results,
      });
    } catch (e) {
      console.error("Failed to log withdrawal:", (e as Error).message);
    }

    return {
      success: successCount > 0,
      withdraw: { destination, tx_count: results.length, success_count: successCount, total_sent_eth: totalSentEth, results },
    };
  }

  if (action === "list_withdrawals") {
    const { data: history } = await supabase
      .from("eth_withdrawals")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    return { success: true, withdrawals: history || [] };
  }

  if (action === "delete_wallet") {
    await supabase.from("ethereum_wallet").delete().eq("id", 1);
    return { success: true };
  }

  return fail("Action inconnue");
}
