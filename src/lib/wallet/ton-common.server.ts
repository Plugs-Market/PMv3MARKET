/**
 * Helpers TON partagés (wallet admin, API de facturation, scanner de confirmation).
 *
 * TON n'utilise pas d'adresses dérivées par facture : une seule adresse de
 * réception est utilisée et chaque facture est identifiée par un commentaire
 * (memo) unique inclus dans la transaction.
 */
import { mnemonicToPrivateKey } from "@ton/crypto";
import { WalletContractV4 } from "@ton/ton";

export const TON_API = "https://toncenter.com/api";
export const TON_DECIMALS = 1e9;

function apiHeaders(): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json" };
  const key = process.env["TONCENTER_API_KEY"];
  if (key) headers["X-API-Key"] = key;
  return headers;
}

export async function tonFetchJson(path: string, init?: RequestInit): Promise<any | null> {
  try {
    const res = await fetch(`${TON_API}${path}`, {
      ...init,
      headers: { ...apiHeaders(), ...(init?.headers as Record<string, string> | undefined) },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Dérive l'adresse TON (wallet v4R2) depuis la mnémonique 24 mots. */
export async function tonWalletFromMnemonic(mnemonic: string) {
  const words = mnemonic.trim().split(/\s+/);
  const keyPair = await mnemonicToPrivateKey(words);
  const wallet = WalletContractV4.create({ workchain: 0, publicKey: keyPair.publicKey });
  return {
    keyPair,
    wallet,
    address: wallet.address.toString({ bounceable: false, urlSafe: true }),
    rawAddress: wallet.address.toRawString(),
    publicKeyHex: Buffer.from(keyPair.publicKey).toString("hex"),
    privateKeyHex: Buffer.from(keyPair.secretKey).toString("hex"),
  };
}

/** Solde en nanotons de l'adresse. */
export async function tonGetBalanceNano(address: string): Promise<bigint> {
  const data = await tonFetchJson(`/v2/getAddressBalance?address=${encodeURIComponent(address)}`);
  const raw = data?.result;
  if (raw === undefined || raw === null) return 0n;
  try {
    return BigInt(String(raw));
  } catch {
    return 0n;
  }
}

export type TonTx = {
  hash: string;
  utime: number;
  type: "incoming" | "outgoing";
  amount_nano: string;
  amount_ton: string;
  comment: string | null;
  counterparty: string | null;
  lt: string | null;
};

/** Transactions récentes de l'adresse (API toncenter v3). */
export async function tonListTransactions(address: string, limit = 60): Promise<TonTx[]> {
  const data = await tonFetchJson(
    `/v3/transactions?account=${encodeURIComponent(address)}&limit=${Math.min(Math.max(limit, 1), 200)}&sort=desc`,
  );
  const rows: any[] = Array.isArray(data?.transactions) ? data.transactions : [];
  const out: TonTx[] = [];

  for (const tx of rows) {
    const inMsg = tx?.in_msg;
    const outMsgs: any[] = Array.isArray(tx?.out_msgs) ? tx.out_msgs : [];

    if (inMsg?.source && inMsg?.value) {
      const nano = BigInt(String(inMsg.value || "0"));
      out.push({
        hash: String(tx.hash || ""),
        utime: Number(tx.now || 0),
        type: "incoming",
        amount_nano: nano.toString(),
        amount_ton: (Number(nano) / TON_DECIMALS).toFixed(9),
        comment: inMsg?.message_content?.decoded?.comment ?? null,
        counterparty: inMsg?.source ?? null,
        lt: tx.lt ? String(tx.lt) : null,
      });
    }

    for (const msg of outMsgs) {
      if (!msg?.destination) continue;
      const nano = BigInt(String(msg.value || "0"));
      out.push({
        hash: String(tx.hash || ""),
        utime: Number(tx.now || 0),
        type: "outgoing",
        amount_nano: nano.toString(),
        amount_ton: (Number(nano) / TON_DECIMALS).toFixed(9),
        comment: msg?.message_content?.decoded?.comment ?? null,
        counterparty: msg?.destination ?? null,
        lt: tx.lt ? String(tx.lt) : null,
      });
    }
  }

  out.sort((a, b) => b.utime - a.utime);
  return out;
}

/**
 * Cherche un paiement entrant correspondant au memo (et au montant attendu).
 * Tolérance de 2 % sur le montant, comme pour les autres devises.
 */
export async function tonFindPayment(
  address: string,
  memo: string,
  expectedTon: number,
): Promise<{ hash: string; confirmations: number; received: number } | null> {
  const txs = await tonListTransactions(address, 100);
  const expectedNano = BigInt(Math.round(expectedTon * TON_DECIMALS));
  const tolerance = BigInt(Math.max(Math.round(Number(expectedNano) * 0.02), 1_000_000));
  const wanted = memo.trim().toLowerCase();

  for (const tx of txs) {
    if (tx.type !== "incoming") continue;
    const comment = (tx.comment || "").trim().toLowerCase();
    if (!comment.includes(wanted)) continue;
    const nano = BigInt(tx.amount_nano);
    if (expectedNano > 0n && nano + tolerance < expectedNano) continue;
    // Sur TON une transaction incluse dans un bloc est finale immédiatement.
    return { hash: tx.hash, confirmations: 1, received: Number(nano) / TON_DECIMALS };
  }
  return null;
}

async function fetchJson(url: string, timeoutMs = 6000): Promise<any | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: "application/json" } });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Cours TON/EUR — plusieurs sources en cascade.
 * Certaines API (CoinGecko) bloquent les IP de datacenter : on ne dépend
 * jamais d'une source unique pour ne pas casser la création de facture.
 */
export async function getTonEurRate(): Promise<number> {
  // 1) Kraken (paire TON/EUR directe, très fiable côté serveur)
  const kraken = await fetchJson("https://api.kraken.com/0/public/Ticker?pair=TONEUR");
  const krakenResult = kraken?.result ? Object.values<any>(kraken.result)[0] : null;
  const krakenRate = Number(krakenResult?.c?.[0]);
  if (krakenRate > 0) return krakenRate;

  // 2) CoinGecko
  const cg = await fetchJson("https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=eur");
  const cgRate = Number(cg?.["the-open-network"]?.eur);
  if (cgRate > 0) return cgRate;

  // 3) CoinPaprika
  const cp = await fetchJson("https://api.coinpaprika.com/v1/tickers/toncoin-the-open-network?quotes=EUR");
  const cpRate = Number(cp?.quotes?.EUR?.price);
  if (cpRate > 0) return cpRate;

  // 4) Binance TON/USDT converti en EUR
  const [binance, usdEur] = await Promise.all([
    fetchJson("https://api.binance.com/api/v3/ticker/price?symbol=TONUSDT"),
    fetchJson("https://api.frankfurter.app/latest?from=USD&to=EUR"),
  ]);
  const tonUsd = Number(binance?.price);
  const eurPerUsd = Number(usdEur?.rates?.EUR);
  if (tonUsd > 0 && eurPerUsd > 0) return tonUsd * eurPerUsd;

  return 0;
}

/** Génère un memo unique court (facile à recopier). */
export function generateTonMemo(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let code = "";
  for (const b of bytes) code += alphabet[b % alphabet.length];
  return `PM-${code}`;
}

/** Lien deep-link TON (wallet Telegram / Tonkeeper). */
export function tonPaymentLink(address: string, amountTon: string | number, memo: string): string {
  const nano = BigInt(Math.round(Number(amountTon) * TON_DECIMALS));
  return `ton://transfer/${address}?amount=${nano.toString()}&text=${encodeURIComponent(memo)}`;
}
