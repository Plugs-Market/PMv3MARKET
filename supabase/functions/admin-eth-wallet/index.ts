import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as bip39 from "https://esm.sh/bip39@3.1.0";
import { HDKey } from "https://esm.sh/@scure/bip32@1.3.3";
import { keccak_256 } from "https://esm.sh/@noble/hashes@1.3.3/sha3";
import { bytesToHex } from "https://esm.sh/@noble/hashes@1.3.3/utils";
import bcrypt from "https://esm.sh/bcryptjs@2.4.3";
import { ethers } from "https://esm.sh/ethers@6.13.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ETH_API = "https://eth.blockscout.com/api/v2";
const ETH_BLOCKSCOUT_HEADERS = {
  "Accept": "application/json",
  "User-Agent": "PlugsMarket/2.43 ETH wallet scanner",
};

// --- AES-GCM ---
function hexToBytes(h: string): Uint8Array {
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < h.length; i += 2) bytes[i / 2] = parseInt(h.substring(i, i + 2), 16);
  return bytes;
}
function bytesToBase64(bytes: Uint8Array): string {
  let b = ""; for (const c of bytes) b += String.fromCharCode(c); return btoa(b);
}
function base64ToBytes(b64: string): Uint8Array {
  const b = atob(b64); const bytes = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i); return bytes;
}

let _cachedKey: CryptoKey | null = null;
async function getAESKey(): Promise<CryptoKey> {
  if (_cachedKey) return _cachedKey;
  const keyHex = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!keyHex) throw new Error("AES_ENCRYPTION_KEY not set");
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    keyBytes = hexToBytes(keyHex);
  } else {
    const encoded = new TextEncoder().encode(keyHex);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    keyBytes = new Uint8Array(hashBuffer);
  }
  _cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return _cachedKey;
}

async function encryptAES(plaintext: string): Promise<string> {
  const key = await getAESKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return bytesToBase64(iv) + ":" + bytesToBase64(new Uint8Array(ciphertext));
}

async function decryptAES(encrypted: string): Promise<string> {
  const key = await getAESKey();
  const [ivB64, ctB64] = encrypted.split(":");
  if (!ivB64 || !ctB64) return encrypted;
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(ctB64);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return new TextDecoder().decode(decrypted);
}

// --- Auth ---
async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase.from("session_tokens").select("user_id, expires_at").eq("token_hash", tokenHash).maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase.from("app_users").select("id, username, grade").eq("id", session.user_id).maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
}

// Ethereum address derivation: m/44'/60'/0'/0/index (BIP44)
function deriveEthAddress(master: ReturnType<typeof HDKey.fromMasterSeed>, change: number, index: number) {
  const path = `m/44'/60'/0'/${change}/${index}`;
  const child = master.derive(path);
  // Ethereum address = last 20 bytes of keccak256(uncompressed public key without prefix)
  // HDKey gives compressed public key, we need to get the uncompressed one
  const pubKeyHex = bytesToHex(child.publicKey!);
  // For ETH we need uncompressed pub key. HDKey publicKey is compressed (33 bytes).
  // We need to decompress it using secp256k1
  // Actually, we can use the private key to derive the address differently
  const privKeyHex = bytesToHex(child.privateKey!);
  
  // Use noble/secp256k1 approach: hash of uncompressed pubkey (without 04 prefix)
  // Since we have compressed pubkey from HDKey, let's compute the address from keccak of raw pubkey
  // HDKey gives 33-byte compressed key. We need 65-byte uncompressed.
  // We'll import secp256k1 to decompress
  const address = pubKeyToEthAddress(child.publicKey!);
  
  return { path, address, publicKey: child.publicKey!, privateKey: child.privateKey! };
}

function pubKeyToEthAddress(compressedPubKey: Uint8Array): string {
  // Decompress the public key manually using the secp256k1 curve
  // p = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F
  const p = BigInt("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F");
  
  const x = BigInt("0x" + bytesToHex(compressedPubKey.slice(1)));
  const prefix = compressedPubKey[0];
  
  // y^2 = x^3 + 7 mod p
  const y2 = (modPow(x, 3n, p) + 7n) % p;
  let y = modPow(y2, (p + 1n) / 4n, p);
  
  const isEven = y % 2n === 0n;
  const wantEven = prefix === 0x02;
  if (isEven !== wantEven) y = p - y;
  
  // Uncompressed public key (without 04 prefix) = x (32 bytes) + y (32 bytes)
  const xBytes = bigIntToBytes(x, 32);
  const yBytes = bigIntToBytes(y, 32);
  const uncompressed = new Uint8Array(64);
  uncompressed.set(xBytes, 0);
  uncompressed.set(yBytes, 32);
  
  // keccak256 hash, take last 20 bytes
  const hash = keccak_256(uncompressed);
  const addressBytes = hash.slice(12);
  
  // EIP-55 checksum encoding
  const addrHex = bytesToHex(addressBytes);
  const addrHash = bytesToHex(keccak_256(new TextEncoder().encode(addrHex)));
  let checksumAddr = "0x";
  for (let i = 0; i < addrHex.length; i++) {
    checksumAddr += parseInt(addrHash[i], 16) >= 8 ? addrHex[i].toUpperCase() : addrHex[i];
  }
  
  return checksumAddr;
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
  const hex = n.toString(16).padStart(length * 2, "0");
  return hexToBytes(hex);
}

let _balanceCache: { ts: number; data: any } | null = null;
let _txCache: { ts: number; data: any } | null = null;


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json();
    const { action, session_token, count } = body;

    const admin = await validateAdmin(supabase, session_token);
    if (!admin) return jsonRes({ success: false, error: "Non autorisé" }, 401);

    // GET WALLET
    if (action === "get_wallet") {
      const { data: w } = await supabase.from("ethereum_wallet").select("*").eq("id", 1).maybeSingle();
      if (!w || !w.seed_encrypted) return jsonRes({ success: true, wallet: null });
      return jsonRes({
        success: true,
        wallet: { address: w.address, public_key: w.public_key, has_seed: !!w.seed_encrypted, created_at: w.created_at },
      });
    }

    // GENERATE WALLET
    if (action === "generate_wallet") {
      const { data: existing } = await supabase.from("ethereum_wallet").select("id").eq("id", 1).maybeSingle();
      if (existing?.id) return jsonRes({ success: false, error: "Un wallet ETH existe déjà. Supprimez-le d'abord." });

      const mnemonic = bip39.generateMnemonic(256);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);
      const derived = deriveEthAddress(master, 0, 0);

      const privateKeyHex = bytesToHex(derived.privateKey);
      const publicKeyHex = bytesToHex(derived.publicKey);

      const seedEncrypted = await encryptAES(mnemonic);
      const privateKeyEncrypted = await encryptAES(privateKeyHex);

      await supabase.from("ethereum_wallet").upsert({
        id: 1,
        seed_encrypted: seedEncrypted,
        private_key_encrypted: privateKeyEncrypted,
        public_key: publicKeyHex,
        address: derived.address,
        updated_at: new Date().toISOString(),
      });

      return jsonRes({
        success: true,
        wallet: { mnemonic, private_key: privateKeyHex, public_key: publicKeyHex, address: derived.address },
      });
    }

    // REVEAL SEED
    if (action === "reveal_seed") {
      const { data: w } = await supabase.from("ethereum_wallet").select("seed_encrypted, private_key_encrypted, public_key, address").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const privateKey = await decryptAES(w.private_key_encrypted!);

      return jsonRes({
        success: true,
        secrets: { mnemonic, private_key: privateKey, public_key: w.public_key, address: w.address },
      });
    }

    // LIST DERIVED ADDRESSES
    if (action === "list_addresses") {
      const addrCount = Math.min(Math.max(count || 20, 1), 100);
      const { data: w } = await supabase.from("ethereum_wallet").select("seed_encrypted").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);

      const addresses: { index: number; path: string; address: string; type: string }[] = [];
      for (let i = 0; i < addrCount; i++) {
        const recv = deriveEthAddress(master, 0, i);
        addresses.push({ index: i, path: recv.path, address: recv.address, type: "receiving" });
      }
      return jsonRes({ success: true, addresses });
    }

    // LIST TRANSACTIONS
    if (action === "list_transactions") {
      const force = !!body.force_refresh;
      const now = Date.now();
      if (!force && _txCache && now - _txCache.ts < 10_000) {
        return jsonRes({ success: true, ..._txCache.data, cached: true });
      }

      const { data: w } = await supabase.from("ethereum_wallet").select("seed_encrypted, address, next_derivation_index").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);

      const scanCount = Math.max(5, (w.next_derivation_index || 1) + 20);
      const allAddresses: string[] = [];
      for (let i = 0; i < scanCount; i++) {
        allAddresses.push(deriveEthAddress(master, 0, i).address);
      }

      const allTxs: any[] = [];
      const seenTxids = new Set<string>();
      const ourSet = new Set(allAddresses.map(a => a.toLowerCase()));

      let cursor = 0;
      const concurrency = 10;
      const worker = async () => {
        while (true) {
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
              const valueEth = Number(valueWei) / 1e18;
              allTxs.push({
                txid: tx.hash,
                confirmed: tx.status === "ok",
                confirmations: tx.confirmations || 0,
                block_height: tx.block || 0,
                block_time: tx.timestamp ? Math.floor(new Date(tx.timestamp).getTime() / 1000) : null,
                fee: tx.fee?.value ? Number(BigInt(tx.fee.value)) / 1e18 : 0,
                value_wei: valueWei.toString(),
                value_eth: valueEth.toFixed(8),
                type: fromUs ? "outgoing" : "incoming",
                address: toUs ? tx.to?.hash : tx.from?.hash,
              });
            }
          } catch {}
        }
      };
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      allTxs.sort((a, b) => (b.block_time || Infinity) - (a.block_time || Infinity));
      const payload = { transactions: allTxs };
      _txCache = { ts: now, data: payload };
      return jsonRes({ success: true, ...payload });
    }


    // LIST SITE INVOICES
    if (action === "list_site_invoices") {
      const { data: invoices } = await supabase
        .from("eth_invoices")
        .select("id, user_id, amount_eur, eth_amount, eth_address, status, created_at, confirmed_at, txid, confirmations, derivation_index")
        .order("created_at", { ascending: false })
        .limit(100);

      if (!invoices || invoices.length === 0) return jsonRes({ success: true, invoices: [] });

      const userIds = [...new Set(invoices.map((i: any) => i.user_id))];
      const { data: users } = await supabase.from("app_users").select("id, username, grade").in("id", userIds);
      const userMap = new Map((users || []).map((u: any) => [u.id, u]));

      const enriched = invoices.map((inv: any) => {
        const u = userMap.get(inv.user_id);
        return { ...inv, username: u?.username || "Inconnu", user_grade: u?.grade || "membre" };
      });

      return jsonRes({ success: true, invoices: enriched });
    }

    // GET BALANCE
    if (action === "get_balance") {
      const force = !!body.force_refresh;
      const now = Date.now();
      if (!force && _balanceCache && now - _balanceCache.ts < 10_000) {
        return jsonRes({ success: true, balance: { ..._balanceCache.data, cached: true } });
      }

      const { data: w } = await supabase.from("ethereum_wallet").select("seed_encrypted, address, next_derivation_index").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);

      const scanCount = Math.max(5, (w.next_derivation_index || 1) + 20);
      const allAddresses: string[] = [];
      for (let i = 0; i < scanCount; i++) {
        allAddresses.push(deriveEthAddress(master, 0, i).address);
      }

      const ETH_RPC = "https://ethereum-rpc.publicnode.com";
      let totalWei = BigInt(0);

      // Single JSON-RPC batch request: all balances at once
      const batchReq = allAddresses.map((addr, idx) => ({
        jsonrpc: "2.0",
        method: "eth_getBalance",
        params: [addr, "latest"],
        id: idx,
      }));

      const [balanceRes, rateRes] = await Promise.all([
        fetch(ETH_RPC, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(batchReq),
        }).catch(() => null),
        fetch("https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=eur").catch(() => null),
      ]);

      try {
        if (balanceRes && balanceRes.ok) {
          const results = await balanceRes.json();
          for (const r of Array.isArray(results) ? results : []) {
            if (r?.result) totalWei += BigInt(r.result);
          }
        }
      } catch {}

      const totalEth = Number(totalWei) / 1e18;
      let ethEurRate = 0;
      try {
        if (rateRes && rateRes.ok) {
          const rateData = await rateRes.json();
          ethEurRate = rateData.ethereum?.eur || 0;
        }
      } catch {}

      const balanceData = {
        total_wei: totalWei.toString(),
        total_eth: totalEth.toFixed(8),
        eth_eur_rate: ethEurRate,
        total_eur: ethEurRate ? parseFloat((totalEth * ethEurRate).toFixed(2)) : null,
        scanned_addresses: allAddresses.length,
      };
      _balanceCache = { ts: now, data: balanceData };

      return jsonRes({ success: true, balance: balanceData });
    }


    // ESTIMATE WITHDRAW (preview)
    if (action === "estimate_withdraw" || action === "withdraw") {
      const destination = String(body.destination || "").trim();
      if (!/^0x[a-fA-F0-9]{40}$/.test(destination)) {
        return jsonRes({ success: false, error: "Adresse de destination invalide" });
      }

      // Re-verify admin password before any withdraw execution
      if (action === "withdraw") {
        const password = String(body.password || "");
        if (!password) return jsonRes({ success: false, error: "Mot de passe requis" });
        const { data: adminRow } = await supabase.from("app_users").select("password_hash").eq("id", admin.id).maybeSingle();
        if (!adminRow?.password_hash) return jsonRes({ success: false, error: "Compte introuvable" });
        const valid = await bcrypt.compare(password, adminRow.password_hash);
        if (!valid) return jsonRes({ success: false, error: "Mot de passe incorrect" });
      }

      const { data: w } = await supabase.from("ethereum_wallet").select("seed_encrypted, next_derivation_index").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);

      const scanCount = Math.max(5, (w.next_derivation_index || 1) + 20);
      const ETH_RPC = "https://ethereum-rpc.publicnode.com";
      const provider = new ethers.JsonRpcProvider(ETH_RPC);

      // Get current gas price
      const feeData = await provider.getFeeData();
      const gasPrice = feeData.gasPrice ?? BigInt(0);
      if (gasPrice === BigInt(0)) return jsonRes({ success: false, error: "Impossible de récupérer le gas price" });

      const GAS_LIMIT = BigInt(21000);
      const gasCost = gasPrice * GAS_LIMIT;

      const sources: Array<{ index: number; address: string; balance_wei: string; sendable_wei: string; private_key: string }> = [];
      let totalSendable = BigInt(0);

      for (let i = 0; i < scanCount; i++) {
        const d = deriveEthAddress(master, 0, i);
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
        return jsonRes({
          success: true,
          estimate: {
            destination,
            gas_price_gwei: Number(gasPrice) / 1e9,
            gas_cost_eth_per_tx: Number(gasCost) / 1e18,
            sources: sources.map(s => ({ index: s.index, address: s.address, balance_eth: (Number(BigInt(s.balance_wei)) / 1e18).toFixed(8), sendable_eth: (Number(BigInt(s.sendable_wei)) / 1e18).toFixed(8) })),
            total_sendable_eth: (Number(totalSendable) / 1e18).toFixed(8),
            tx_count: sources.length,
          },
        });
      }

      // EXECUTE WITHDRAW
      if (sources.length === 0) {
        return jsonRes({ success: false, error: "Aucune adresse avec un solde suffisant pour couvrir les frais de gaz" });
      }

      const chainId = BigInt(1); // Ethereum mainnet
      const results: Array<{ index: number; address: string; txid?: string; error?: string; amount_eth?: string }> = [];

      for (const s of sources) {
        try {
          const wallet = new ethers.Wallet(s.private_key, provider);
          const nonce = await provider.getTransactionCount(s.address, "pending");
          const tx = {
            to: destination,
            value: BigInt(s.sendable_wei),
            gasLimit: GAS_LIMIT,
            gasPrice: gasPrice,
            nonce,
            chainId,
            type: 0,
          };
          const sent = await wallet.sendTransaction(tx);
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

      const successCount = results.filter(r => r.txid).length;
      const totalSentEth = (Number(totalSendable) / 1e18).toFixed(8);

      // Audit log
      try {
        await supabase.from("eth_withdrawals").insert({
          admin_user_id: admin.id,
          admin_username: admin.username,
          destination,
          total_sent_eth: totalSentEth,
          tx_count: results.length,
          success_count: successCount,
          results,
        });
      } catch (e) {
        console.error("Failed to log withdrawal:", (e as Error).message);
      }

      return jsonRes({
        success: successCount > 0,
        withdraw: {
          destination,
          tx_count: results.length,
          success_count: successCount,
          total_sent_eth: totalSentEth,
          results,
        },
      });
    }

    // LIST WITHDRAWALS HISTORY
    if (action === "list_withdrawals") {
      const { data: history } = await supabase
        .from("eth_withdrawals")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      return jsonRes({ success: true, withdrawals: history || [] });
    }

    // DELETE WALLET
    if (action === "delete_wallet") {
      await supabase.from("ethereum_wallet").delete().eq("id", 1);
      return jsonRes({ success: true });
    }

    return jsonRes({ success: false, error: "Action inconnue" });
  } catch (e) {
    return jsonRes({ success: false, error: (e as Error).message }, 500);
  }
});
