import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { generateMnemonic, mnemonicToSeed } from "https://esm.sh/@scure/bip39@1.5.4";
import { wordlist } from "https://esm.sh/@scure/bip39@1.5.4/wordlists/english";
import { HDKey } from "https://esm.sh/@scure/bip32@1.6.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ── Session validation ──
async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function validateUser(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  return user || null;
}

// ── AES-GCM encryption ──
async function getKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const combined = new Uint8Array(iv.length + new Uint8Array(cipher).length);
  combined.set(iv);
  combined.set(new Uint8Array(cipher), iv.length);
  return btoa(String.fromCharCode(...combined));
}

async function decrypt(encoded: string): Promise<string> {
  const key = await getKey();
  const combined = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

// ── Crypto helpers ──
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Encode(bytes: Uint8Array): string {
  let num = BigInt(0);
  for (const byte of bytes) {
    num = num * 256n + BigInt(byte);
  }
  let result = "";
  while (num > 0n) {
    result = BASE58_ALPHABET[Number(num % 58n)] + result;
    num = num / 58n;
  }
  for (const byte of bytes) {
    if (byte === 0) result = "1" + result;
    else break;
  }
  return result;
}

// ── Bech32 encoding for SegWit addresses ──
const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function bech32Polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((b >> i) & 1) chk ^= GEN[i];
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (const c of hrp) ret.push(c.charCodeAt(0) >> 5);
  ret.push(0);
  for (const c of hrp) ret.push(c.charCodeAt(0) & 31);
  return ret;
}

function bech32CreateChecksum(hrp: string, data: number[]): number[] {
  const values = bech32HrpExpand(hrp).concat(data).concat([0, 0, 0, 0, 0, 0]);
  const polymod = bech32Polymod(values) ^ 1;
  const ret: number[] = [];
  for (let i = 0; i < 6; i++) ret.push((polymod >> (5 * (5 - i))) & 31);
  return ret;
}

function bech32Encode(hrp: string, data: number[]): string {
  const combined = data.concat(bech32CreateChecksum(hrp, data));
  return hrp + "1" + combined.map(d => BECH32_CHARSET[d]).join("");
}

function convertBits(data: Uint8Array, fromBits: number, toBits: number, pad: boolean): number[] {
  let acc = 0, bits = 0;
  const ret: number[] = [];
  const maxv = (1 << toBits) - 1;
  for (const value of data) {
    acc = (acc << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      ret.push((acc >> bits) & maxv);
    }
  }
  if (pad && bits > 0) ret.push((acc << (toBits - bits)) & maxv);
  return ret;
}

function segwitAddress(hrp: string, witnessVersion: number, witnessProgram: Uint8Array): string {
  const data = [witnessVersion].concat(convertBits(witnessProgram, 8, 5, true));
  return bech32Encode(hrp, data);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hash(data: Uint8Array): Promise<Uint8Array> {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(hash);
}

// RIPEMD-160 implementation
function ripemd160(message: Uint8Array): Uint8Array {
  const K1 = [0x00000000, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e];
  const K2 = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0x00000000];
  const R1 = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,7,4,13,1,10,6,15,3,12,0,9,5,2,14,11,8,3,10,14,4,9,15,8,1,2,7,0,6,13,11,5,12,1,9,11,10,0,8,12,4,13,3,7,15,14,5,6,2,4,0,5,9,7,12,2,10,14,1,3,8,11,6,15,13];
  const R2 = [5,14,7,0,9,2,11,4,13,6,15,8,1,10,3,12,6,11,3,7,0,13,5,10,14,15,8,12,4,9,1,2,15,5,1,3,7,14,6,9,11,8,12,2,10,0,4,13,8,6,4,1,3,11,15,0,5,12,2,13,9,7,10,14,12,15,10,4,1,5,8,7,6,2,13,14,0,3,9,11];
  const S1 = [11,14,15,12,5,8,7,9,11,13,14,15,6,7,9,8,7,6,8,13,11,9,7,15,7,12,15,9,11,7,13,12,11,13,6,7,14,9,13,15,14,8,13,6,5,12,7,5,11,12,14,15,14,15,9,8,9,14,5,6,8,6,5,12,9,15,5,11,6,8,13,12,5,12,13,14,11,8,5,6];
  const S2 = [8,9,9,11,13,15,15,5,7,7,8,11,14,14,12,6,9,13,15,7,12,8,9,11,7,7,12,7,6,15,13,11,9,7,15,11,8,6,6,14,12,13,5,14,13,13,7,5,15,5,8,11,14,14,6,14,6,9,12,9,12,5,15,8,8,5,12,9,12,5,14,6,8,13,6,5,15,13,11,11];

  function rotl(x: number, n: number) { return ((x << n) | (x >>> (32 - n))) >>> 0; }
  function f(j: number, x: number, y: number, z: number) {
    if (j < 16) return (x ^ y ^ z) >>> 0;
    if (j < 32) return ((x & y) | (~x & z)) >>> 0;
    if (j < 48) return ((x | ~y) ^ z) >>> 0;
    if (j < 64) return ((x & z) | (y & ~z)) >>> 0;
    return (x ^ (y | ~z)) >>> 0;
  }

  const msgLen = message.length;
  const bitLen = msgLen * 8;
  const padLen = (msgLen % 64 < 56 ? 56 : 120) - (msgLen % 64);
  const padded = new Uint8Array(msgLen + padLen + 8);
  padded.set(message);
  padded[msgLen] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, bitLen >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(bitLen / 0x100000000), true);

  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;

  for (let offset = 0; offset < padded.length; offset += 64) {
    const w: number[] = [];
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, true);
    }

    let al = h0, bl = h1, cl = h2, dl = h3, el = h4;
    let ar = h0, br = h1, cr = h2, dr = h3, er = h4;

    for (let j = 0; j < 80; j++) {
      let t = (al + f(j, bl, cl, dl) + w[R1[j]] + K1[Math.floor(j / 16)]) >>> 0;
      t = (rotl(t, S1[j]) + el) >>> 0;
      al = el; el = dl; dl = rotl(cl, 10); cl = bl; bl = t;

      t = (ar + f(79 - j, br, cr, dr) + w[R2[j]] + K2[Math.floor(j / 16)]) >>> 0;
      t = (rotl(t, S2[j]) + er) >>> 0;
      ar = er; er = dr; dr = rotl(cr, 10); cr = br; br = t;
    }

    const t2 = (h1 + cl + dr) >>> 0;
    h1 = (h2 + dl + er) >>> 0;
    h2 = (h3 + el + ar) >>> 0;
    h3 = (h4 + al + br) >>> 0;
    h4 = (h0 + bl + cr) >>> 0;
    h0 = t2;
  }

  const result = new Uint8Array(20);
  const rv = new DataView(result.buffer);
  rv.setUint32(0, h0, true); rv.setUint32(4, h1, true); rv.setUint32(8, h2, true);
  rv.setUint32(12, h3, true); rv.setUint32(16, h4, true);
  return result;
}

// ── BIP39/BIP32 Bitcoin address generation ──
async function pubkeyToAddress(pubkey: Uint8Array, versionByte: number): Promise<string> {
  const sha = await sha256Hash(pubkey);
  const hash160 = ripemd160(sha);
  const versioned = new Uint8Array(1 + hash160.length);
  versioned[0] = versionByte;
  versioned.set(hash160, 1);
  const checksum1 = await sha256Hash(versioned);
  const checksum2 = await sha256Hash(checksum1);
  const full = new Uint8Array(versioned.length + 4);
  full.set(versioned);
  full.set(checksum2.slice(0, 4), versioned.length);
  return base58Encode(full);
}

async function generateBtcFromMnemonic(mnemonic: string): Promise<{ privateKeyHex: string; address: string }> {
  const seed = await mnemonicToSeed(mnemonic);
  const master = HDKey.fromMasterSeed(seed);
  const child = master.derive("m/44'/0'/0'/0/0");
  const privateKeyHex = bytesToHex(child.privateKey!);
  const address = await pubkeyToAddress(child.publicKey!, 0x00); // BTC mainnet
  return { privateKeyHex, address };
}

// ── BlockCypher API helpers ──
const BC_BASE = "https://api.blockcypher.com/v1/btc/main";

async function getBalance(address: string): Promise<{ balance: number; unconfirmed_balance: number }> {
  const resp = await fetch(`${BC_BASE}/addrs/${address}/balance`);
  if (!resp.ok) return { balance: 0, unconfirmed_balance: 0 };
  const data = await resp.json();
  return { balance: data.balance || 0, unconfirmed_balance: data.unconfirmed_balance || 0 };
}

async function getTransactions(address: string): Promise<unknown[]> {
  const resp = await fetch(`${BC_BASE}/addrs/${address}/full?limit=20`);
  if (!resp.ok) return [];
  const data = await resp.json();
  return (data.txs || []).map((tx: Record<string, unknown>) => ({
    hash: tx.hash,
    confirmed: tx.confirmed,
    received: tx.received,
    total: tx.total,
    fees: tx.fees,
    inputs: (tx.inputs as Record<string, unknown>[])?.map((i: Record<string, unknown>) => ({
      addresses: i.addresses,
      output_value: i.output_value,
    })),
    outputs: (tx.outputs as Record<string, unknown>[])?.map((o: Record<string, unknown>) => ({
      addresses: o.addresses,
      value: o.value,
    })),
  }));
}

async function sendBtc(
  privateKeyHex: string,
  fromAddress: string,
  toAddress: string,
  amountSatoshis: number
): Promise<{ success: boolean; tx_hash?: string; error?: string }> {
  const newTxResp = await fetch(`${BC_BASE}/txs/new`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      inputs: [{ addresses: [fromAddress] }],
      outputs: [{ addresses: [toAddress], value: amountSatoshis }],
    }),
  });
  if (!newTxResp.ok) {
    const errData = await newTxResp.json().catch(() => ({}));
    return { success: false, error: (errData as Record<string, string>).error || "Failed to create transaction" };
  }
  const txSkeleton = await newTxResp.json();
  if (!txSkeleton.tosign || txSkeleton.tosign.length === 0) {
    return { success: false, error: txSkeleton.errors?.[0]?.error || "No data to sign" };
  }
  const sendResp = await fetch(`${BC_BASE}/txs/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...txSkeleton, private: privateKeyHex }),
  });
  if (!sendResp.ok) {
    const errData = await sendResp.json().catch(() => ({}));
    return { success: false, error: (errData as Record<string, string>).error || "Failed to send transaction" };
  }
  const result = await sendResp.json();
  return { success: true, tx_hash: result.tx?.hash };
}

// ── Main handler ──
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const body = await req.json();
    const { action, session_token } = body;

    const user = await validateUser(supabase, session_token);
    if (!user) {
      return new Response(JSON.stringify({ success: false, error: "Non authentifié" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CREATE WALLET ──
    if (action === "create_wallet") {
      const { data: existing } = await supabase
        .from("wallets")
        .select("id, btc_address")
        .eq("user_id", user.id)
        .maybeSingle();

      if (existing?.btc_address) {
        return new Response(JSON.stringify({ success: false, error: "Wallet déjà créé" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check if a wallet row exists with a seed (LTC created first)
      let mnemonic: string;
      if (existing?.id) {
        const { data: seedRow } = await supabase
          .from("wallets")
          .select("encrypted_seed")
          .eq("user_id", user.id)
          .maybeSingle();
        if (seedRow?.encrypted_seed) {
          mnemonic = await decrypt(seedRow.encrypted_seed);
        } else {
          mnemonic = generateMnemonic(wordlist);
        }
      } else {
        mnemonic = generateMnemonic(wordlist);
      }

      const { privateKeyHex, address } = await generateBtcFromMnemonic(mnemonic);
      const encryptedKey = await encrypt(privateKeyHex);
      const encryptedSeed = await encrypt(mnemonic);

      if (existing?.id) {
        const { error: updateErr } = await supabase
          .from("wallets")
          .update({ btc_address: address, encrypted_private_key: encryptedKey, encrypted_seed: encryptedSeed })
          .eq("user_id", user.id);
        if (updateErr) {
          return new Response(JSON.stringify({ success: false, error: "Erreur lors de la création" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } else {
        const { error: insertErr } = await supabase.from("wallets").insert({
          user_id: user.id,
          btc_address: address,
          encrypted_private_key: encryptedKey,
          encrypted_seed: encryptedSeed,
        });
        if (insertErr) {
          return new Response(JSON.stringify({ success: false, error: "Erreur lors de la création" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      return new Response(
        JSON.stringify({ success: true, address, seed_phrase: mnemonic }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET WALLET ──
    if (action === "get_wallet") {
      const { data: wallet } = await supabase
        .from("wallets")
        .select("id, btc_address, created_at")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet || !wallet.btc_address) {
        return new Response(
          JSON.stringify({ success: true, wallet: null }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const balanceData = await getBalance(wallet.btc_address);

      return new Response(
        JSON.stringify({
          success: true,
          wallet: {
            address: wallet.btc_address,
            created_at: wallet.created_at,
            balance_satoshis: balanceData.balance,
            unconfirmed_satoshis: balanceData.unconfirmed_balance,
          },
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET TRANSACTIONS ──
    if (action === "get_transactions") {
      const { data: wallet } = await supabase
        .from("wallets")
        .select("btc_address")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet?.btc_address) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun wallet trouvé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const txs = await getTransactions(wallet.btc_address);
      return new Response(
        JSON.stringify({ success: true, transactions: txs, address: wallet.btc_address }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── SEND BTC ──
    if (action === "send_btc") {
      const { to_address, amount_satoshis } = body;

      if (!to_address || typeof to_address !== "string" || to_address.length < 26 || to_address.length > 62) {
        return new Response(
          JSON.stringify({ success: false, error: "Adresse Bitcoin invalide" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!amount_satoshis || typeof amount_satoshis !== "number" || amount_satoshis < 546) {
        return new Response(
          JSON.stringify({ success: false, error: "Montant invalide (minimum 546 satoshis)" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: wallet } = await supabase
        .from("wallets")
        .select("btc_address, encrypted_private_key")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet?.btc_address) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun wallet trouvé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const privateKeyHex = await decrypt(wallet.encrypted_private_key);
      const result = await sendBtc(privateKeyHex, wallet.btc_address, to_address, amount_satoshis);

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CONVERT BTC TO EUR ──
    if (action === "convert_to_eur") {
      const { amount_satoshis } = body;

      if (!amount_satoshis || typeof amount_satoshis !== "number" || amount_satoshis < 546) {
        return new Response(
          JSON.stringify({ success: false, error: "Montant invalide (minimum 546 satoshis)" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: userWallet } = await supabase
        .from("wallets")
        .select("btc_address, encrypted_private_key")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!userWallet?.btc_address) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun wallet trouvé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: adminUser } = await supabase
        .from("app_users")
        .select("id")
        .eq("grade", "Admin")
        .limit(1)
        .maybeSingle();

      if (!adminUser) {
        return new Response(
          JSON.stringify({ success: false, error: "Wallet admin introuvable" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: adminWallet } = await supabase
        .from("wallets")
        .select("btc_address")
        .eq("user_id", adminUser.id)
        .maybeSingle();

      if (!adminWallet?.btc_address) {
        return new Response(
          JSON.stringify({ success: false, error: "Le wallet admin n'est pas encore créé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const priceResp = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur");
      const priceData = priceResp.ok ? await priceResp.json() : null;
      const eurRate = priceData?.bitcoin?.eur;

      if (!eurRate || eurRate <= 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Impossible de récupérer le prix BTC/EUR" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const btcAmount = amount_satoshis / 1e8;
      const eurAmount = btcAmount * eurRate;

      const privateKeyHex = await decrypt(userWallet.encrypted_private_key);
      const sendResult = await sendBtc(privateKeyHex, userWallet.btc_address, adminWallet.btc_address, amount_satoshis);

      if (!sendResult.success) {
        return new Response(
          JSON.stringify({ success: false, error: sendResult.error || "Échec de la transaction" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const txHash = sendResult.tx_hash;
      let confirmed = false;
      const maxAttempts = 30;
      for (let i = 0; i < maxAttempts; i++) {
        const txResp = await fetch(`${BC_BASE}/txs/${txHash}`);
        if (txResp.ok) {
          const txData = await txResp.json();
          if (txData.confirmations && txData.confirmations >= 1) {
            confirmed = true;
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 10000));
      }

      if (!confirmed) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Transaction envoyée mais pas encore confirmée. Le solde sera crédité après confirmation.",
            tx_hash: txHash,
            pending: true,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: currentUser } = await supabase
        .from("app_users")
        .select("balance_eur")
        .eq("id", user.id)
        .maybeSingle();

      const newBalance = (currentUser?.balance_eur || 0) + eurAmount;

      await supabase
        .from("app_users")
        .update({ balance_eur: newBalance })
        .eq("id", user.id);

      return new Response(
        JSON.stringify({
          success: true,
          eur_credited: Math.round(eurAmount * 100) / 100,
          new_balance_eur: Math.round(newBalance * 100) / 100,
          tx_hash: txHash,
          rate_used: eurRate,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET SEED PHRASE ──
    if (action === "get_seed") {
      const { data: wallet } = await supabase
        .from("wallets")
        .select("encrypted_seed")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet?.encrypted_seed) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucune seed phrase trouvée (wallet créé avant la mise à jour)" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const seedPhrase = await decrypt(wallet.encrypted_seed);
      return new Response(
        JSON.stringify({ success: true, seed_phrase: seedPhrase }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET PRIVATE KEY (for backup) ──
    if (action === "get_private_key") {
      const { data: wallet } = await supabase
        .from("wallets")
        .select("encrypted_private_key")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet?.encrypted_private_key) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun wallet trouvé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const privateKeyHex = await decrypt(wallet.encrypted_private_key);
      return new Response(
        JSON.stringify({ success: true, private_key: privateKeyHex }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET BTC PRICE ──
    if (action === "get_price") {
      const resp = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,eur");
      const data = resp.ok ? await resp.json() : { bitcoin: { usd: 0, eur: 0 } };
      return new Response(
        JSON.stringify({ success: true, price: data.bitcoin }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ success: false, error: "Action inconnue" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("wallet-api error:", err);
    return new Response(JSON.stringify({ success: false, error: "Erreur interne" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
