// Helpers de dérivation HD (BTC / LTC / ETH) — version TanStack (serveur).
import * as bip39 from "bip39";
import { HDKey } from "@scure/bip32";
import * as btc from "@scure/btc-signer";
import { ethers } from "ethers";
import { decryptAES } from "@/lib/crypto/aes.server";

export const LITECOIN = {
  bech32: "ltc",
  pubKeyHash: 0x30,
  scriptHash: 0x32,
  wif: 0xb0,
};

export type PayoutCurrency = "btc" | "ltc" | "eth" | "ton";

async function masterFromSeed(seedEncrypted: string) {
  const mnemonic = await decryptAES(seedEncrypted);
  const seed = await bip39.mnemonicToSeed(mnemonic);
  return { master: HDKey.fromMasterSeed(seed), mnemonic };
}

export function deriveBtc(master: HDKey, change: number, index: number) {
  const path = `m/84'/0'/0'/${change}/${index}`;
  const child = master.derive(path);
  const payment = btc.p2wpkh(child.publicKey!);
  return { path, address: payment.address!, publicKey: child.publicKey!, privateKey: child.privateKey! };
}

export function deriveLtc(master: HDKey, change: number, index: number) {
  const path = `m/84'/2'/0'/${change}/${index}`;
  const child = master.derive(path);
  const payment = btc.p2wpkh(child.publicKey!, LITECOIN);
  return { path, address: payment.address!, publicKey: child.publicKey!, privateKey: child.privateKey! };
}

export function deriveEth(mnemonic: string, change: number, index: number) {
  const path = `m/44'/60'/0'/${change}/${index}`;
  const w = ethers.HDNodeWallet.fromPhrase(mnemonic, undefined, path);
  return { path, address: w.address, privateKey: w.privateKey };
}

const WALLET_TABLES: Record<PayoutCurrency, string> = {
  btc: "bitcoin_wallet",
  ltc: "litecoin_wallet",
  eth: "ethereum_wallet",
  ton: "ton_wallet",
};

export async function deriveNextReceiveAddress(supabase: any, currency: PayoutCurrency): Promise<string | null> {
  const table = WALLET_TABLES[currency];
  // TON n'utilise pas de dérivation : une seule adresse de réception.
  if (currency === "ton") {
    const { data: tw } = await supabase.from("ton_wallet").select("address").eq("id", 1).maybeSingle();
    return tw?.address || null;
  }
  const { data: w } = await supabase
    .from(table)
    .select("seed_encrypted, next_derivation_index")
    .eq("id", 1)
    .maybeSingle();
  if (!w?.seed_encrypted) return null;

  const index = Number(w.next_derivation_index) || 1;
  const { master, mnemonic } = await masterFromSeed(w.seed_encrypted);

  let address: string;
  if (currency === "btc") address = deriveBtc(master, 0, index).address;
  else if (currency === "ltc") address = deriveLtc(master, 0, index).address;
  else address = deriveEth(mnemonic, 0, index).address;

  await supabase.from(table).update({ next_derivation_index: index + 1 }).eq("id", 1);
  return address;
}

export async function loadMaster(supabase: any, currency: PayoutCurrency) {
  if (currency === "ton") return null;
  const table = WALLET_TABLES[currency];
  const { data: w } = await supabase
    .from(table)
    .select("seed_encrypted, next_derivation_index")
    .eq("id", 1)
    .maybeSingle();
  if (!w?.seed_encrypted) return null;
  const { master, mnemonic } = await masterFromSeed(w.seed_encrypted);
  return { master, mnemonic, nextIndex: Number(w.next_derivation_index) || 1 };
}
