import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as bip39 from "https://esm.sh/bip39@3.1.0";
import { HDKey } from "https://esm.sh/@scure/bip32@1.3.3";
import * as btc from "https://esm.sh/@scure/btc-signer@1.2.1";
import { hex } from "https://esm.sh/@scure/base@1.1.5";
import bcrypt from "https://esm.sh/bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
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
  if (!user || (user.grade !== "Admin")) return null;
  return user;
}

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
}

// In-memory balance cache (TTL 30s) — shared across invocations on same isolate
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
      const { data: w } = await supabase.from("bitcoin_wallet").select("*").eq("id", 1).maybeSingle();
      if (!w || !w.seed_encrypted) {
        return jsonRes({ success: true, wallet: null });
      }

      return jsonRes({
        success: true,
        wallet: {
          address: w.address,
          public_key: w.public_key,
          has_seed: !!w.seed_encrypted,
          created_at: w.created_at,
        },
      });
    }

    // GENERATE WALLET
    if (action === "generate_wallet") {

      // Check if wallet already exists
      const { data: existing } = await supabase.from("bitcoin_wallet").select("id").eq("id", 1).maybeSingle();
      if (existing?.id) {
        return jsonRes({ success: false, error: "Un wallet existe déjà. Supprimez-le d'abord." });
      }

      // Generate BIP39 mnemonic (24 words)
      const mnemonic = bip39.generateMnemonic(256);
      const seed = await bip39.mnemonicToSeed(mnemonic);

      // Derive BIP84 (native segwit) m/84'/0'/0'/0/0
      const master = HDKey.fromMasterSeed(seed);
      const child = master.derive("m/84'/0'/0'/0/0");

      const privateKeyHex = hex.encode(child.privateKey!);
      const publicKeyHex = hex.encode(child.publicKey!);

      // Generate native segwit address (bc1...)
      const payment = btc.p2wpkh(child.publicKey!);
      const address = payment.address!;

      // Encrypt sensitive data
      const seedEncrypted = await encryptAES(mnemonic);
      const privateKeyEncrypted = await encryptAES(privateKeyHex);

      await supabase.from("bitcoin_wallet").upsert({
        id: 1,
        seed_encrypted: seedEncrypted,
        private_key_encrypted: privateKeyEncrypted,
        public_key: publicKeyHex,
        address: address,
        updated_at: new Date().toISOString(),
      });

      return jsonRes({
        success: true,
        wallet: {
          mnemonic,
          private_key: privateKeyHex,
          public_key: publicKeyHex,
          address,
        },
      });
    }

    // REVEAL SEED (one-time reveal)
    if (action === "reveal_seed") {

      const { data: w } = await supabase.from("bitcoin_wallet").select("seed_encrypted, private_key_encrypted, public_key, address").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const privateKey = await decryptAES(w.private_key_encrypted!);

      return jsonRes({
        success: true,
        secrets: {
          mnemonic,
          private_key: privateKey,
          public_key: w.public_key,
          address: w.address,
        },
      });
    }

    // LIST DERIVED ADDRESSES
    if (action === "list_addresses") {
      const addrCount = Math.min(Math.max(count || 20, 1), 100);

      const { data: w } = await supabase.from("bitcoin_wallet").select("seed_encrypted").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);

      const addresses: { index: number; path: string; address: string; type: string }[] = [];

      // Derive receiving addresses m/84'/0'/0'/0/i
      for (let i = 0; i < addrCount; i++) {
        const path = `m/84'/0'/0'/0/${i}`;
        const child = master.derive(path);
        const payment = btc.p2wpkh(child.publicKey!);
        addresses.push({ index: i, path, address: payment.address!, type: "receiving" });
      }

      // Derive change addresses m/84'/0'/0'/1/i
      for (let i = 0; i < addrCount; i++) {
        const path = `m/84'/0'/0'/1/${i}`;
        const child = master.derive(path);
        const payment = btc.p2wpkh(child.publicKey!);
        addresses.push({ index: i, path, address: payment.address!, type: "change" });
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

      const { data: w } = await supabase.from("bitcoin_wallet").select("seed_encrypted, address, next_derivation_index").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);

      const scanCount = Math.max(10, (w.next_derivation_index || 1) + 20);
      const allAddresses: string[] = [];
      for (let i = 0; i < scanCount; i++) {
        const recv = master.derive(`m/84'/0'/0'/0/${i}`);
        allAddresses.push(btc.p2wpkh(recv.publicKey!).address!);
        const chg = master.derive(`m/84'/0'/0'/1/${i}`);
        allAddresses.push(btc.p2wpkh(chg.publicKey!).address!);
      }
      const ourAddressSet = new Set(allAddresses);

      // Parallel: tip + all address tx fetches
      const tipPromise = fetch("https://blockstream.info/api/blocks/tip/height")
        .then(r => r.ok ? r.text() : "0").then(t => parseInt(t, 10) || 0).catch(() => 0);

      const allTxs: any[] = [];
      const seenTxids = new Set<string>();
      let cursor = 0;
      const concurrency = 12;
      const worker = async () => {
        while (true) {
          const i = cursor++;
          if (i >= allAddresses.length) return;
          const addr = allAddresses[i];
          try {
            const res = await fetch(`https://blockstream.info/api/address/${addr}/txs`);
            if (!res.ok) continue;
            const txs = await res.json();
            for (const tx of txs) {
              if (seenTxids.has(tx.txid)) continue;
              seenTxids.add(tx.txid);
              let received = 0, sent = 0;
              for (const vout of tx.vout || []) {
                if (vout.scriptpubkey_address && ourAddressSet.has(vout.scriptpubkey_address)) received += vout.value || 0;
              }
              for (const vin of tx.vin || []) {
                if (vin.prevout?.scriptpubkey_address && ourAddressSet.has(vin.prevout.scriptpubkey_address)) sent += vin.prevout.value || 0;
              }
              const netValue = received - sent;
              allTxs.push({
                txid: tx.txid,
                confirmed: tx.status?.confirmed || false,
                _blockHeight: tx.status?.block_height || 0,
                block_height: tx.status?.block_height || 0,
                block_time: tx.status?.block_time || null,
                fee: tx.fee || 0,
                value_sat: Math.abs(netValue),
                value_btc: (Math.abs(netValue) / 1e8).toFixed(8),
                type: netValue >= 0 ? "incoming" : "outgoing",
                address: addr,
              });
            }
          } catch {}
        }
      };
      const [tipHeight] = await Promise.all([tipPromise, ...Array.from({ length: concurrency }, () => worker())]);
      for (const t of allTxs) {
        t.confirmations = t.confirmed && tipHeight > 0 ? tipHeight - t._blockHeight + 1 : 0;
        delete t._blockHeight;
      }
      allTxs.sort((a, b) => (b.block_time || Infinity) - (a.block_time || Infinity));

      const payload = { transactions: allTxs, tip_height: tipHeight };
      _txCache = { ts: now, data: payload };
      return jsonRes({ success: true, ...payload });
    }


    // LIST SITE INVOICES (internal recharges)
    if (action === "list_site_invoices") {
      const { data: invoices } = await supabase
        .from("invoices")
        .select("id, user_id, amount_eur, btc_amount, btc_address, status, created_at, confirmed_at, txid, confirmations, derivation_index")
        .order("created_at", { ascending: false })
        .limit(100);

      if (!invoices || invoices.length === 0) {
        return jsonRes({ success: true, invoices: [] });
      }

      // Fetch usernames
      const userIds = [...new Set(invoices.map((i: any) => i.user_id))];
      const { data: users } = await supabase.from("app_users").select("id, username, grade").in("id", userIds);
      const userMap = new Map((users || []).map((u: any) => [u.id, u]));

      const enriched = invoices.map((inv: any) => {
        const u = userMap.get(inv.user_id);
        return {
          ...inv,
          username: u?.username || "Inconnu",
          user_grade: u?.grade || "membre",
        };
      });

      return jsonRes({ success: true, invoices: enriched });
    }

    // WITHDRAW BTC — requires full Admin grade + password re-validation + rate limiting
    if (action === "withdraw") {
      if (admin.grade !== "Admin") {
        return jsonRes({ success: false, error: "Seul un administrateur complet peut effectuer un retrait" }, 403);
      }

      // SECURITY: Rate limit withdrawals (max 3 attempts per 30 min)
      const withdrawRateKey = `withdraw:${admin.id}`;
      const windowStart30 = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      await supabase.from("rate_limits").delete().lt("window_start", windowStart30);
      const { data: rateData } = await supabase
        .from("rate_limits")
        .select("id, attempts")
        .eq("key", withdrawRateKey)
        .gte("window_start", windowStart30)
        .maybeSingle();
      if (rateData && rateData.attempts >= 3) {
        return jsonRes({ success: false, error: "Trop de tentatives de retrait. Réessayez dans 30 minutes." }, 429);
      }
      if (!rateData) {
        await supabase.from("rate_limits").insert({ key: withdrawRateKey, attempts: 1, window_start: new Date().toISOString() });
      } else {
        await supabase.from("rate_limits").update({ attempts: rateData.attempts + 1 }).eq("id", rateData.id);
      }

      // SECURITY: Require password re-validation
      const { admin_password } = body;
      if (!admin_password || typeof admin_password !== "string") {
        return jsonRes({ success: false, error: "Mot de passe administrateur requis pour valider le retrait" }, 400);
      }

      // Fetch admin's password hash
      const { data: adminUser } = await supabase
        .from("app_users")
        .select("password_hash")
        .eq("id", admin.id)
        .maybeSingle();
      if (!adminUser?.password_hash) {
        return jsonRes({ success: false, error: "Erreur de vérification du compte" }, 500);
      }

      // Verify password (support bcrypt variants)
      let passwordValid = false;
      const hash = adminUser.password_hash;
      if (hash.startsWith("$2")) {
        try {
          passwordValid = bcrypt.compareSync(admin_password, hash);
          if (!passwordValid && hash.startsWith("$2y$")) {
            passwordValid = bcrypt.compareSync(admin_password, `$2b$${hash.slice(4)}`);
          }
          if (!passwordValid && hash.startsWith("$2a$")) {
            passwordValid = bcrypt.compareSync(admin_password, `$2b$${hash.slice(4)}`);
          }
        } catch {}
      }

      if (!passwordValid) {
        return jsonRes({ success: false, error: "Mot de passe incorrect" }, 403);
      }

      // Reset rate limit on successful password validation
      if (rateData) {
        await supabase.from("rate_limits").delete().eq("id", rateData.id);
      }

      const { destination, amount_sats, fee_rate } = body;
      if (!destination || typeof destination !== "string" || !destination.startsWith("bc1")) {
        return jsonRes({ success: false, error: "Adresse de destination invalide (bc1... requis)" });
      }
      const amountSats = parseInt(amount_sats);
      if (!amountSats || amountSats < 546) {
        return jsonRes({ success: false, error: "Montant minimum: 546 sats (dust limit)" });
      }
      if (amountSats > 100_000_000) {
        return jsonRes({ success: false, error: "Montant maximum: 1 BTC par transaction" });
      }
      const feeRate = Math.min(Math.max(parseInt(fee_rate) || 5, 1), 500); // clamp 1-500 sat/vB

      const { data: w } = await supabase.from("bitcoin_wallet").select("seed_encrypted, next_derivation_index").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);

      // Derive addresses + private keys (scan all used indices + gap)
      const scanCount = Math.max(10, (w.next_derivation_index || 1) + 20);
      const addrKeys: { address: string; privKey: Uint8Array; pubKey: Uint8Array; path: string }[] = [];
      for (let i = 0; i < scanCount; i++) {
        for (const change of [0, 1]) {
          const path = `m/84'/0'/0'/${change}/${i}`;
          const child = master.derive(path);
          const payment = btc.p2wpkh(child.publicKey!);
          addrKeys.push({ address: payment.address!, privKey: child.privateKey!, pubKey: child.publicKey!, path });
        }
      }
      const addrMap = new Map(addrKeys.map(a => [a.address, a]));

      // Collect UTXOs
      interface UTXO { txid: string; vout: number; value: number; address: string; }
      const utxos: UTXO[] = [];
      for (const ak of addrKeys) {
        try {
          const res = await fetch(`https://blockstream.info/api/address/${ak.address}/utxo`);
          if (!res.ok) continue;
          const data = await res.json();
          for (const u of data) {
            utxos.push({ txid: u.txid, vout: u.vout, value: u.status?.value || u.value, address: ak.address });
          }
        } catch {}
      }

      // Sort UTXOs by value desc for efficient selection
      utxos.sort((a, b) => b.value - a.value);

      const totalAvailable = utxos.reduce((s, u) => s + u.value, 0);
      // Estimate fee: ~68 vB per input + 31 vB per output + 10 overhead
      const estimateVsize = (inputs: number, outputs: number) => inputs * 68 + outputs * 31 + 10;

      // Select UTXOs (simple greedy)
      const selectedUtxos: UTXO[] = [];
      let selectedValue = 0;
      for (const u of utxos) {
        selectedUtxos.push(u);
        selectedValue += u.value;
        const estFee = estimateVsize(selectedUtxos.length, 2) * feeRate;
        if (selectedValue >= amountSats + estFee) break;
      }

      const numOutputs = 2; // destination + change
      const estFee = estimateVsize(selectedUtxos.length, numOutputs) * feeRate;
      if (selectedValue < amountSats + estFee) {
        return jsonRes({
          success: false,
          error: `Solde insuffisant. Disponible: ${totalAvailable} sats, Requis: ${amountSats + estFee} sats (dont ~${estFee} frais)`,
        });
      }

      const changeValue = selectedValue - amountSats - estFee;

      // Build transaction
      const tx = new btc.Transaction();

      // Add inputs - fetch raw tx hex for each input
      for (const u of selectedUtxos) {
        const ak = addrMap.get(u.address)!;
        const payment = btc.p2wpkh(ak.pubKey);
        tx.addInput({
          txid: u.txid,
          index: u.vout,
          witnessUtxo: {
            script: payment.script,
            amount: BigInt(u.value),
          },
        });
      }

      // Add outputs
      tx.addOutputAddress(destination, BigInt(amountSats));

      // Add change output if > dust
      if (changeValue > 546) {
        // Use first change address
        const changeAddr = addrKeys.find(a => a.path.includes("/1/"))?.address || addrKeys[0].address;
        tx.addOutputAddress(changeAddr, BigInt(changeValue));
      }

      // Sign inputs
      for (let i = 0; i < selectedUtxos.length; i++) {
        const ak = addrMap.get(selectedUtxos[i].address)!;
        tx.sign(ak.privKey);
      }
      tx.finalize();

      // Broadcast
      const rawHex = hex.encode(tx.extract());
      const broadcastRes = await fetch("https://blockstream.info/api/tx", {
        method: "POST",
        body: rawHex,
      });

      if (!broadcastRes.ok) {
        const errText = await broadcastRes.text();
        return jsonRes({ success: false, error: `Erreur de diffusion: ${errText}` });
      }

      const txid = await broadcastRes.text();
      return jsonRes({
        success: true,
        txid: txid.trim(),
        amount_sats: amountSats,
        fee_sats: estFee,
        change_sats: changeValue > 546 ? changeValue : 0,
      });
    }

    // GET BALANCE
    if (action === "get_balance") {
      // Short-TTL cache (per-instance) so repeated opens are instant.
      const force = !!body.force_refresh;
      const now = Date.now();
      if (!force && _balanceCache && now - _balanceCache.ts < 10_000) {
        return jsonRes({ success: true, balance: { ..._balanceCache.data, cached: true } });
      }

      const { data: w } = await supabase.from("bitcoin_wallet").select("seed_encrypted, address, next_derivation_index").eq("id", 1).maybeSingle();
      if (!w?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet trouvé" });

      const mnemonic = await decryptAES(w.seed_encrypted);
      const seed = await bip39.mnemonicToSeed(mnemonic);
      const master = HDKey.fromMasterSeed(seed);

      const scanCount = Math.max(10, (w.next_derivation_index || 1) + 20);
      const allAddresses: string[] = [];
      for (let i = 0; i < scanCount; i++) {
        const recv = master.derive(`m/84'/0'/0'/0/${i}`);
        allAddresses.push(btc.p2wpkh(recv.publicKey!).address!);
        const chg = master.derive(`m/84'/0'/0'/1/${i}`);
        allAddresses.push(btc.p2wpkh(chg.publicKey!).address!);
      }

      // Parallel fetch with concurrency cap
      const concurrency = 12;
      let totalSats = 0;
      let i = 0;
      async function worker() {
        while (i < allAddresses.length) {
          const idx = i++;
          const addr = allAddresses[idx];
          try {
            const res = await fetch(`https://blockstream.info/api/address/${addr}`);
            if (!res.ok) continue;
            const info = await res.json();
            const funded = (info.chain_stats?.funded_txo_sum || 0) + (info.mempool_stats?.funded_txo_sum || 0);
            const spent = (info.chain_stats?.spent_txo_sum || 0) + (info.mempool_stats?.spent_txo_sum || 0);
            totalSats += funded - spent;
          } catch {}
        }
      }
      const [, , rateRes] = await Promise.all([
        Promise.all(Array.from({ length: concurrency }, () => worker())),
        Promise.resolve(),
        fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur").catch(() => null),
      ]);

      const totalBtc = totalSats / 1e8;
      let btcEurRate = 0;
      try {
        if (rateRes && rateRes.ok) {
          const rateData = await rateRes.json();
          btcEurRate = rateData.bitcoin?.eur || 0;
        }
      } catch {}
      if (!btcEurRate) {
        try {
          const rateRes2 = await fetch("https://blockchain.info/ticker");
          const rateData2 = await rateRes2.json();
          btcEurRate = rateData2?.EUR?.last || 0;
        } catch {}
      }

      const balanceData = {
        total_sats: totalSats,
        total_btc: totalBtc.toFixed(8),
        btc_eur_rate: btcEurRate,
        total_eur: btcEurRate ? parseFloat((totalBtc * btcEurRate).toFixed(2)) : null,
        scanned_addresses: allAddresses.length,
      };
      _balanceCache = { ts: now, data: balanceData };

      return jsonRes({ success: true, balance: balanceData });
    }


    // DELETE WALLET
    if (action === "delete_wallet") {

      await supabase.from("bitcoin_wallet").delete().eq("id", 1);
      return jsonRes({ success: true });
    }

    return jsonRes({ success: false, error: "Action inconnue" });
  } catch (e) {
    return jsonRes({ success: false, error: (e as Error).message }, 500);
  }
});
