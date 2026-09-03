/**
 * Wallet TON (Toncoin) — même contrat d'actions que les wallets BTC/LTC/ETH.
 * Mnémonique native TON (24 mots), wallet v4R2, une seule adresse de réception,
 * les factures sont identifiées par un commentaire (memo) unique.
 */
import bcrypt from "bcryptjs";
import { mnemonicNew } from "@ton/crypto";
import { internal, external, beginCell, storeMessage, Address, SendMode } from "@ton/ton";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { decryptAES, encryptAES } from "@/lib/crypto/aes.server";
import {
  TON_DECIMALS,
  getTonEurRate,
  tonFetchJson,
  tonGetBalanceNano,
  tonListTransactions,
  tonWalletFromMnemonic,
} from "@/lib/wallet/ton-common.server";

type Any = any;

const fail = (error: string) => ({ success: false, error });

let _balanceCache: { ts: number; data: Any } | null = null;
let _txCache: { ts: number; data: Any } | null = null;

export function isValidTonAddress(value: string): boolean {
  try {
    Address.parse(value);
    return true;
  } catch {
    return false;
  }
}

async function loadWalletRow() {
  const supabase = supabaseAdmin as Any;
  const { data } = await supabase.from("ton_wallet").select("*").eq("id", 1).maybeSingle();
  return data as Any;
}

export async function getTonReceiveAddress(): Promise<string | null> {
  const w = await loadWalletRow();
  return w?.address || null;
}

async function getSeqno(address: string): Promise<number> {
  const data = await tonFetchJson(
    `/v2/runGetMethod`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address, method: "seqno", stack: [] }),
    },
  );
  const raw = data?.result?.stack?.[0]?.[1];
  if (typeof raw === "string") {
    try {
      return Number(BigInt(raw));
    } catch {
      return 0;
    }
  }
  return 0;
}

export async function handleTonWallet(body: Record<string, Any>) {
  const supabase = supabaseAdmin as Any;
  const admin = await requireAdmin(body.session_token);
  const action = String(body.action || "");

  if (action === "get_wallet") {
    const w = await loadWalletRow();
    if (!w || !w.seed_encrypted) return { success: true, wallet: null };
    return {
      success: true,
      wallet: { address: w.address, public_key: w.public_key, has_seed: !!w.seed_encrypted, created_at: w.created_at },
    };
  }

  if (action === "generate_wallet") {
    const existing = await loadWalletRow();
    if (existing?.id) return fail("Un wallet TON existe déjà. Supprimez-le d'abord.");

    const words = await mnemonicNew(24);
    const mnemonic = words.join(" ");
    const derived = await tonWalletFromMnemonic(mnemonic);

    await supabase.from("ton_wallet").upsert({
      id: 1,
      seed_encrypted: await encryptAES(mnemonic),
      private_key_encrypted: await encryptAES(derived.privateKeyHex),
      public_key: derived.publicKeyHex,
      address: derived.address,
      updated_at: new Date().toISOString(),
    });

    return {
      success: true,
      wallet: {
        mnemonic,
        private_key: derived.privateKeyHex,
        public_key: derived.publicKeyHex,
        address: derived.address,
      },
    };
  }

  if (action === "reveal_seed") {
    const w = await loadWalletRow();
    if (!w?.seed_encrypted) return fail("Aucun wallet trouvé");
    return {
      success: true,
      secrets: {
        mnemonic: await decryptAES(w.seed_encrypted),
        private_key: w.private_key_encrypted ? await decryptAES(w.private_key_encrypted) : null,
        public_key: w.public_key,
        address: w.address,
      },
    };
  }

  if (action === "list_addresses") {
    const w = await loadWalletRow();
    if (!w?.address) return fail("Aucun wallet trouvé");
    return {
      success: true,
      addresses: [{ index: 0, path: "TON v4R2", address: w.address, type: "receiving" }],
    };
  }

  if (action === "list_transactions") {
    const force = !!body.force_refresh;
    const now = Date.now();
    if (!force && _txCache && now - _txCache.ts < 10_000) return { success: true, ..._txCache.data, cached: true };

    const w = await loadWalletRow();
    if (!w?.address) return fail("Aucun wallet trouvé");
    const txs = await tonListTransactions(w.address, 100);
    const payload = {
      transactions: txs.map((t) => ({
        txid: t.hash,
        confirmed: true,
        confirmations: 1,
        block_time: t.utime,
        value_nano: t.amount_nano,
        value_ton: t.amount_ton,
        type: t.type,
        comment: t.comment,
        address: t.counterparty,
      })),
    };
    _txCache = { ts: now, data: payload };
    return { success: true, ...payload };
  }

  if (action === "list_site_invoices") {
    const { data: invoices } = await supabase
      .from("ton_invoices")
      .select("id, user_id, amount_eur, ton_amount, ton_address, memo, status, created_at, confirmed_at, txid, confirmations")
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

    const w = await loadWalletRow();
    if (!w?.address) return fail("Aucun wallet trouvé");

    const [nano, rate] = await Promise.all([tonGetBalanceNano(w.address), getTonEurRate()]);
    const totalTon = Number(nano) / TON_DECIMALS;
    const balanceData = {
      total_nano: nano.toString(),
      total_ton: totalTon.toFixed(9),
      ton_eur_rate: rate,
      total_eur: rate ? parseFloat((totalTon * rate).toFixed(2)) : null,
      scanned_addresses: 1,
    };
    _balanceCache = { ts: now, data: balanceData };
    return { success: true, balance: balanceData };
  }

  if (action === "withdraw") {
    const withdrawRateKey = `ton_withdraw:${admin.id}`;
    const windowStart30 = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    await supabase.from("rate_limits").delete().lt("window_start", windowStart30);
    const { data: rateData } = await supabase
      .from("rate_limits")
      .select("id, attempts")
      .eq("key", withdrawRateKey)
      .gte("window_start", windowStart30)
      .maybeSingle();
    if (rateData && rateData.attempts >= 3) return fail("Trop de tentatives. Réessayez dans 30 min.");
    if (!rateData) {
      await supabase.from("rate_limits").insert({ key: withdrawRateKey, attempts: 1, window_start: new Date().toISOString() });
    } else {
      await supabase.from("rate_limits").update({ attempts: rateData.attempts + 1 }).eq("id", rateData.id);
    }

    const admin_password = body.admin_password;
    if (!admin_password || typeof admin_password !== "string") return fail("Mot de passe requis");
    const { data: adminUser } = await supabase.from("app_users").select("password_hash, username").eq("id", admin.id).maybeSingle();
    if (!adminUser?.password_hash) return fail("Erreur vérification");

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

    const destination = String(body.destination || "");
    if (!destination || !isValidTonAddress(destination)) return fail("Adresse TON invalide");

    const amountNano = BigInt(Math.round(Number(body.amount_nano ?? Number(body.amount_ton || 0) * TON_DECIMALS)));
    if (!amountNano || amountNano < 10_000_000n) return fail("Montant minimum : 0.01 TON");

    const w = await loadWalletRow();
    if (!w?.seed_encrypted || !w.address) return fail("Aucun wallet trouvé");

    const available = await tonGetBalanceNano(w.address);
    const sendAll = !!body.send_all;
    if (!sendAll && available < amountNano + 10_000_000n) {
      return fail(`Solde insuffisant. Disponible: ${(Number(available) / TON_DECIMALS).toFixed(4)} TON`);
    }

    const mnemonic = await decryptAES(w.seed_encrypted);
    const derived = await tonWalletFromMnemonic(mnemonic);
    const seqno = await getSeqno(w.address);

    const transfer = derived.wallet.createTransfer({
      seqno,
      secretKey: derived.keyPair.secretKey,
      sendMode: sendAll
        ? SendMode.CARRY_ALL_REMAINING_BALANCE + SendMode.IGNORE_ERRORS
        : SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS,
      messages: [
        internal({
          to: destination,
          value: sendAll ? 0n : amountNano,
          body: typeof body.comment === "string" && body.comment ? String(body.comment).slice(0, 120) : undefined,
          bounce: false,
        }),
      ],
    });

    const ext = external({
      to: derived.wallet.address,
      init: seqno === 0 ? derived.wallet.init : undefined,
      body: transfer,
    });
    const boc = beginCell().store(storeMessage(ext)).endCell().toBoc().toString("base64");

    const sent = await tonFetchJson(`/v2/sendBocReturnHash`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ boc }),
    });
    if (!sent || sent.ok === false) return fail("Erreur de diffusion de la transaction TON");

    const txid = sent?.result?.hash || "";
    await supabase.from("ton_withdrawals").insert({
      admin_user_id: admin.id,
      admin_username: adminUser.username || "admin",
      destination,
      total_sent_ton: sendAll ? (Number(available) / TON_DECIMALS).toFixed(9) : (Number(amountNano) / TON_DECIMALS).toFixed(9),
      tx_count: 1,
      success_count: 1,
      results: [{ txid, destination }],
    });

    return {
      success: true,
      txid,
      amount_nano: sendAll ? available.toString() : amountNano.toString(),
      amount_ton: sendAll ? (Number(available) / TON_DECIMALS).toFixed(9) : (Number(amountNano) / TON_DECIMALS).toFixed(9),
    };
  }

  if (action === "delete_wallet") {
    await supabase.from("ton_wallet").delete().eq("id", 1);
    _balanceCache = null;
    _txCache = null;
    return { success: true };
  }

  return fail("Action inconnue");
}
