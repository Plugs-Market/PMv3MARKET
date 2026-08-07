/**
 * Wallet Bitcoin (portage fidèle de l'edge function `admin-wallet`).
 * HD BIP84 (bech32 bc1...), scan Blockstream, retrait signé côté serveur.
 */
import * as bip39 from "bip39";
import { HDKey } from "@scure/bip32";
import * as btc from "@scure/btc-signer";
import { hex } from "@scure/base";
import bcrypt from "bcryptjs";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { decryptAES, encryptAES } from "@/lib/crypto/aes.server";

type Any = any;

let _balanceCache: { ts: number; data: Any } | null = null;
let _txCache: { ts: number; data: Any } | null = null;

const fail = (error: string) => ({ success: false, error });

async function loadMaster(seedEncrypted: string) {
  const mnemonic = await decryptAES(seedEncrypted);
  const seed = await bip39.mnemonicToSeed(mnemonic);
  return { mnemonic, master: HDKey.fromMasterSeed(seed) };
}

export async function handleBtcWallet(body: Record<string, Any>) {
  const supabase = supabaseAdmin as Any;
  const admin = await requireAdmin(body.session_token);
  const action = String(body.action || "");

  if (action === "get_wallet") {
    const { data: w } = await supabase.from("bitcoin_wallet").select("*").eq("id", 1).maybeSingle();
    if (!w || !w.seed_encrypted) return { success: true, wallet: null };
    return {
      success: true,
      wallet: {
        address: w.address,
        public_key: w.public_key,
        has_seed: !!w.seed_encrypted,
        created_at: w.created_at,
      },
    };
  }

  if (action === "generate_wallet") {
    const { data: existing } = await supabase.from("bitcoin_wallet").select("id").eq("id", 1).maybeSingle();
    if (existing?.id) return fail("Un wallet existe déjà. Supprimez-le d'abord.");

    const mnemonic = bip39.generateMnemonic(256);
    const seed = await bip39.mnemonicToSeed(mnemonic);
    const master = HDKey.fromMasterSeed(seed);
    const child = master.derive("m/84'/0'/0'/0/0");

    const privateKeyHex = hex.encode(child.privateKey!);
    const publicKeyHex = hex.encode(child.publicKey!);
    const address = btc.p2wpkh(child.publicKey!).address!;

    await supabase.from("bitcoin_wallet").upsert({
      id: 1,
      seed_encrypted: await encryptAES(mnemonic),
      private_key_encrypted: await encryptAES(privateKeyHex),
      public_key: publicKeyHex,
      address,
      updated_at: new Date().toISOString(),
    });

    return { success: true, wallet: { mnemonic, private_key: privateKeyHex, public_key: publicKeyHex, address } };
  }

  if (action === "reveal_seed") {
    const { data: w } = await supabase
      .from("bitcoin_wallet")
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
    const { data: w } = await supabase.from("bitcoin_wallet").select("seed_encrypted").eq("id", 1).maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);

    const addresses: { index: number; path: string; address: string; type: string }[] = [];
    for (const [change, type] of [[0, "receiving"], [1, "change"]] as const) {
      for (let i = 0; i < addrCount; i++) {
        const path = `m/84'/0'/0'/${change}/${i}`;
        const child = master.derive(path);
        addresses.push({ index: i, path, address: btc.p2wpkh(child.publicKey!).address!, type });
      }
    }
    return { success: true, addresses };
  }

  if (action === "list_transactions") {
    const force = !!body.force_refresh;
    const now = Date.now();
    if (!force && _txCache && now - _txCache.ts < 10_000) {
      return { success: true, ..._txCache.data, cached: true };
    }

    const { data: w } = await supabase
      .from("bitcoin_wallet")
      .select("seed_encrypted, address, next_derivation_index")
      .eq("id", 1)
      .maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);

    const scanCount = Math.max(10, (w.next_derivation_index || 1) + 20);
    const allAddresses: string[] = [];
    for (let i = 0; i < scanCount; i++) {
      allAddresses.push(btc.p2wpkh(master.derive(`m/84'/0'/0'/0/${i}`).publicKey!).address!);
      allAddresses.push(btc.p2wpkh(master.derive(`m/84'/0'/0'/1/${i}`).publicKey!).address!);
    }
    const ourAddressSet = new Set(allAddresses);

    const tipPromise = fetch("https://blockstream.info/api/blocks/tip/height")
      .then((r) => (r.ok ? r.text() : "0"))
      .then((t) => parseInt(t, 10) || 0)
      .catch(() => 0);

    const allTxs: Any[] = [];
    const seenTxids = new Set<string>();
    let cursor = 0;
    const worker = async () => {
      for (;;) {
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
            let received = 0;
            let sent = 0;
            for (const vout of tx.vout || []) {
              if (vout.scriptpubkey_address && ourAddressSet.has(vout.scriptpubkey_address)) received += vout.value || 0;
            }
            for (const vin of tx.vin || []) {
              if (vin.prevout?.scriptpubkey_address && ourAddressSet.has(vin.prevout.scriptpubkey_address)) {
                sent += vin.prevout.value || 0;
              }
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
        } catch { /* ignore */ }
      }
    };
    const [tipHeight] = await Promise.all([tipPromise, ...Array.from({ length: 12 }, () => worker())]);
    for (const t of allTxs) {
      t.confirmations = t.confirmed && (tipHeight as number) > 0 ? (tipHeight as number) - t._blockHeight + 1 : 0;
      delete t._blockHeight;
    }
    allTxs.sort((a, b) => (b.block_time || Infinity) - (a.block_time || Infinity));

    const payload = { transactions: allTxs, tip_height: tipHeight };
    _txCache = { ts: now, data: payload };
    return { success: true, ...payload };
  }

  if (action === "list_site_invoices") {
    const { data: invoices } = await supabase
      .from("invoices")
      .select("id, user_id, amount_eur, btc_amount, btc_address, status, created_at, confirmed_at, txid, confirmations, derivation_index")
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

  if (action === "withdraw") {
    // Rate limit : 3 tentatives / 30 min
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
      return fail("Trop de tentatives de retrait. Réessayez dans 30 minutes.");
    }
    if (!rateData) {
      await supabase.from("rate_limits").insert({ key: withdrawRateKey, attempts: 1, window_start: new Date().toISOString() });
    } else {
      await supabase.from("rate_limits").update({ attempts: rateData.attempts + 1 }).eq("id", rateData.id);
    }

    const admin_password = body.admin_password;
    if (!admin_password || typeof admin_password !== "string") {
      return fail("Mot de passe administrateur requis pour valider le retrait");
    }
    const { data: adminUser } = await supabase.from("app_users").select("password_hash").eq("id", admin.id).maybeSingle();
    if (!adminUser?.password_hash) return fail("Erreur de vérification du compte");

    let passwordValid = false;
    const hash: string = adminUser.password_hash;
    if (hash.startsWith("$2")) {
      try {
        passwordValid = bcrypt.compareSync(admin_password, hash);
        if (!passwordValid && (hash.startsWith("$2y$") || hash.startsWith("$2a$"))) {
          passwordValid = bcrypt.compareSync(admin_password, `$2b$${hash.slice(4)}`);
        }
      } catch { /* ignore */ }
    }
    if (!passwordValid) return fail("Mot de passe incorrect");
    if (rateData) await supabase.from("rate_limits").delete().eq("id", rateData.id);

    const destination = body.destination;
    if (!destination || typeof destination !== "string" || !destination.startsWith("bc1")) {
      return fail("Adresse de destination invalide (bc1... requis)");
    }
    const amountSats = parseInt(String(body.amount_sats));
    if (!amountSats || amountSats < 546) return fail("Montant minimum: 546 sats (dust limit)");
    if (amountSats > 100_000_000) return fail("Montant maximum: 1 BTC par transaction");
    const feeRate = Math.min(Math.max(parseInt(String(body.fee_rate)) || 5, 1), 500);

    const { data: w } = await supabase
      .from("bitcoin_wallet")
      .select("seed_encrypted, next_derivation_index")
      .eq("id", 1)
      .maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);

    const scanCount = Math.max(10, (w.next_derivation_index || 1) + 20);
    const addrKeys: { address: string; privKey: Uint8Array; pubKey: Uint8Array; path: string }[] = [];
    for (let i = 0; i < scanCount; i++) {
      for (const change of [0, 1]) {
        const path = `m/84'/0'/0'/${change}/${i}`;
        const child = master.derive(path);
        addrKeys.push({
          address: btc.p2wpkh(child.publicKey!).address!,
          privKey: child.privateKey!,
          pubKey: child.publicKey!,
          path,
        });
      }
    }
    const addrMap = new Map(addrKeys.map((a) => [a.address, a]));

    interface UTXO { txid: string; vout: number; value: number; address: string }
    const utxos: UTXO[] = [];
    for (const ak of addrKeys) {
      try {
        const res = await fetch(`https://blockstream.info/api/address/${ak.address}/utxo`);
        if (!res.ok) continue;
        const data = await res.json();
        for (const u of data) {
          utxos.push({ txid: u.txid, vout: u.vout, value: u.status?.value || u.value, address: ak.address });
        }
      } catch { /* ignore */ }
    }
    utxos.sort((a, b) => b.value - a.value);

    const totalAvailable = utxos.reduce((s, u) => s + u.value, 0);
    const estimateVsize = (inputs: number, outputs: number) => inputs * 68 + outputs * 31 + 10;

    const selectedUtxos: UTXO[] = [];
    let selectedValue = 0;
    for (const u of utxos) {
      selectedUtxos.push(u);
      selectedValue += u.value;
      if (selectedValue >= amountSats + estimateVsize(selectedUtxos.length, 2) * feeRate) break;
    }

    const estFee = estimateVsize(selectedUtxos.length, 2) * feeRate;
    if (selectedValue < amountSats + estFee) {
      return fail(
        `Solde insuffisant. Disponible: ${totalAvailable} sats, Requis: ${amountSats + estFee} sats (dont ~${estFee} frais)`,
      );
    }
    const changeValue = selectedValue - amountSats - estFee;

    const tx = new btc.Transaction();
    for (const u of selectedUtxos) {
      const ak = addrMap.get(u.address)!;
      const payment = btc.p2wpkh(ak.pubKey);
      tx.addInput({
        txid: u.txid,
        index: u.vout,
        witnessUtxo: { script: payment.script, amount: BigInt(u.value) },
      });
    }
    tx.addOutputAddress(destination, BigInt(amountSats));
    if (changeValue > 546) {
      const changeAddr = addrKeys.find((a) => a.path.includes("/1/"))?.address || addrKeys[0].address;
      tx.addOutputAddress(changeAddr, BigInt(changeValue));
    }
    for (let i = 0; i < selectedUtxos.length; i++) {
      const ak = addrMap.get(selectedUtxos[i].address)!;
      tx.sign(ak.privKey);
    }
    tx.finalize();

    const rawHex = hex.encode(tx.extract());
    const broadcastRes = await fetch("https://blockstream.info/api/tx", { method: "POST", body: rawHex });
    if (!broadcastRes.ok) return fail(`Erreur de diffusion: ${await broadcastRes.text()}`);
    const txid = await broadcastRes.text();

    return {
      success: true,
      txid: txid.trim(),
      amount_sats: amountSats,
      fee_sats: estFee,
      change_sats: changeValue > 546 ? changeValue : 0,
    };
  }

  if (action === "get_balance") {
    const force = !!body.force_refresh;
    const now = Date.now();
    if (!force && _balanceCache && now - _balanceCache.ts < 10_000) {
      return { success: true, balance: { ..._balanceCache.data, cached: true } };
    }

    const { data: w } = await supabase
      .from("bitcoin_wallet")
      .select("seed_encrypted, address, next_derivation_index")
      .eq("id", 1)
      .maybeSingle();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    const { master } = await loadMaster(w.seed_encrypted);

    const scanCount = Math.max(10, (w.next_derivation_index || 1) + 20);
    const allAddresses: string[] = [];
    for (let i = 0; i < scanCount; i++) {
      allAddresses.push(btc.p2wpkh(master.derive(`m/84'/0'/0'/0/${i}`).publicKey!).address!);
      allAddresses.push(btc.p2wpkh(master.derive(`m/84'/0'/0'/1/${i}`).publicKey!).address!);
    }

    let totalSats = 0;
    let i = 0;
    const worker = async () => {
      while (i < allAddresses.length) {
        const addr = allAddresses[i++];
        try {
          const res = await fetch(`https://blockstream.info/api/address/${addr}`);
          if (!res.ok) continue;
          const info = await res.json();
          const funded = (info.chain_stats?.funded_txo_sum || 0) + (info.mempool_stats?.funded_txo_sum || 0);
          const spent = (info.chain_stats?.spent_txo_sum || 0) + (info.mempool_stats?.spent_txo_sum || 0);
          totalSats += funded - spent;
        } catch { /* ignore */ }
      }
    };
    const [, rateRes] = await Promise.all([
      Promise.all(Array.from({ length: 12 }, () => worker())),
      fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur").catch(() => null),
    ]);

    const totalBtc = totalSats / 1e8;
    let btcEurRate = 0;
    try {
      if (rateRes && rateRes.ok) btcEurRate = (await rateRes.json()).bitcoin?.eur || 0;
    } catch { /* ignore */ }
    if (!btcEurRate) {
      try {
        const rateRes2 = await fetch("https://blockchain.info/ticker");
        btcEurRate = (await rateRes2.json())?.EUR?.last || 0;
      } catch { /* ignore */ }
    }

    const balanceData = {
      total_sats: totalSats,
      total_btc: totalBtc.toFixed(8),
      btc_eur_rate: btcEurRate,
      total_eur: btcEurRate ? parseFloat((totalBtc * btcEurRate).toFixed(2)) : null,
      scanned_addresses: allAddresses.length,
    };
    _balanceCache = { ts: now, data: balanceData };
    return { success: true, balance: balanceData };
  }

  if (action === "delete_wallet") {
    await supabase.from("bitcoin_wallet").delete().eq("id", 1);
    return { success: true };
  }

  return fail("Action inconnue");
}
