import { createClient } from "@supabase/supabase-js";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";
import { notifyUser } from "@/lib/server/notify-telegram.server";
import { triggerBitrefillFulfill, triggerKinguinFulfill } from "@/lib/webhooks/fulfill-triggers.server";
import { autoForwardPaidOrder } from "@/lib/server/reseller-forward.server";
import * as bip39 from "bip39";
import { HDKey } from "@scure/bip32";
import { keccak_256 } from "@noble/hashes/sha3";
import { bytesToHex } from "@noble/hashes/utils";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ETH_API = "https://eth.blockscout.com/api/v2";

// --- AES decrypt ---
function hexToBytes(h: string): any {
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < h.length; i += 2) bytes[i / 2] = parseInt(h.substring(i, i + 2), 16);
  return bytes;
}
function base64ToBytes(b64: string): any {
  const b = atob(b64); const bytes = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i); return bytes;
}

let _cachedKey: CryptoKey | null = null;
async function getAESKey(): Promise<CryptoKey> {
  if (_cachedKey) return _cachedKey;
  const keyHex = process.env["AES_ENCRYPTION_KEY"];
  if (!keyHex) throw new Error("AES_ENCRYPTION_KEY not set");
  let keyBytes: any;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    keyBytes = hexToBytes(keyHex);
  } else {
    const encoded = new TextEncoder().encode(keyHex);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    keyBytes = new Uint8Array(hashBuffer);
  }
  _cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return _cachedKey;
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
  return await hashSessionToken(value);
}

async function validateUser(supabase: any, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase.from("session_tokens").select("user_id, expires_at").in("token_hash", [tokenHash, await legacySessionTokenHash(token)]).maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase.from("app_users").select("id, username, grade, balance_eur").eq("id", session.user_id).maybeSingle();
  return user || null;
}

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
}

async function getEthEurRate(): Promise<number> {
  const { getCryptoEurRate } = await import("@/lib/wallet/crypto-rate-sources.server");
  return getCryptoEurRate("eth");
}

// --- ETH address derivation ---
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

function bigIntToBytes(n: bigint, length: number): any {
  const hex = n.toString(16).padStart(length * 2, "0");
  return hexToBytes(hex);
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
  const xBytes = bigIntToBytes(x, 32);
  const yBytes = bigIntToBytes(y, 32);
  const uncompressed = new Uint8Array(64);
  uncompressed.set(xBytes, 0);
  uncompressed.set(yBytes, 32);
  const hash = keccak_256(uncompressed);
  const addressBytes = hash.slice(12);
  const addrHex = bytesToHex(addressBytes);
  const addrHash = bytesToHex(keccak_256(new TextEncoder().encode(addrHex)));
  let checksumAddr = "0x";
  for (let i = 0; i < addrHex.length; i++) {
    checksumAddr += parseInt(addrHash[i], 16) >= 8 ? addrHex[i].toUpperCase() : addrHex[i];
  }
  return checksumAddr;
}

async function deriveEthAddr(mnemonic: string, index: number): Promise<string> {
  const seed = await bip39.mnemonicToSeed(mnemonic);
  const master = HDKey.fromMasterSeed(seed);
  const child = master.derive(`m/44'/60'/0'/0/${index}`);
  if (!child.publicKey) throw new Error("Dérivation indisponible");
  return pubKeyToEthAddress(child.publicKey);
}

export async function handleEthInvoiceApi(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
    const body = await req.json();
    const { action, session_token } = body;

    // CREATE INVOICE
    if (action === "create_invoice") {
      if ((await import("@/lib/shop/retired-payment-methods")).RETIRED_PAYMENT_METHODS.length > 0) return jsonRes({ success: false, error: "Ce moyen de paiement a été retiré, utilisez v2 PAY" }, 410);
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: pm } = await supabase.from("payment_methods").select("is_enabled").eq("code", "eth").maybeSingle();
      if (!pm?.is_enabled) return jsonRes({ success: false, error: "Mode de paiement ETH désactivé" }, 403);

      const pendingOrderId = body.pending_order_id || null;
      let amount_eur: number;
      if (pendingOrderId) {
        const { data: ord } = await supabase
          .from("orders")
          .select("id, user_id, status, total")
          .eq("id", pendingOrderId)
          .maybeSingle();
        if (!ord || ord.user_id !== user.id || ord.status !== "en_attente") {
          return jsonRes({ success: false, error: "Commande introuvable ou déjà payée" }, 400);
        }
        amount_eur = Number(ord.total);
        const { data: existing } = await supabase
          .from("eth_invoices")
          .select("id, amount_eur, eth_amount, eth_address, expires_at, status, pending_order_id")
          .eq("pending_order_id", pendingOrderId)
          .in("status", ["pending", "confirmed"])
          .order("created_at", { ascending: false })
          .maybeSingle();
        if (existing) {
          if (existing.status === "confirmed") {
            return jsonRes({ success: false, error: "Commande déjà payée" }, 400);
          }
          if (new Date(existing.expires_at) > new Date()) {
            const ethEurRateNow = await getEthEurRate();
            return jsonRes({
              success: true,
              invoice: {
                id: existing.id,
                amount_eur: Number(existing.amount_eur),
                eth_amount: existing.eth_amount,
                eth_address: existing.eth_address,
                eth_eur_rate: ethEurRateNow,
                expires_at: existing.expires_at,
                status: "pending",
                pending_order_id: pendingOrderId,
              },
            });
          }
          const { data: expired, error: expireError } = await supabase.from("eth_invoices").update({ status: "expired" }).eq("id", existing.id).eq("status", "pending").is("txid", null).select("id").maybeSingle();
          if (expireError || !expired) return jsonRes({ success: false, error: "Paiement en cours ou confirmé : actualisez la commande" }, 409);
        }
      } else {
        amount_eur = parseFloat(body.amount_eur);
      }
      if (!amount_eur || amount_eur < 1 || amount_eur > 10000) return jsonRes({ success: false, error: "Montant invalide (1-10000€)" });

      const { data: wallet } = await supabase.from("ethereum_wallet").select("seed_encrypted, next_derivation_index").eq("id", 1).maybeSingle();
      if (!wallet?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet ETH configuré" });

      const ethEurRate = await getEthEurRate();
      if (!ethEurRate) return jsonRes({ success: false, error: "Cours ETH/EUR indisponible, réessayez dans un instant" });
      const ethAmount = (amount_eur / ethEurRate).toFixed(8);

      const mnemonic = await decryptAES(wallet.seed_encrypted);
      const derivIndex = wallet.next_derivation_index || 1;
      const ethAddress = await deriveEthAddr(mnemonic, derivIndex);

      await supabase.from("ethereum_wallet").update({ next_derivation_index: derivIndex + 1 }).eq("id", 1);

      const { data: invoice, error: invErr } = await supabase.from("eth_invoices").insert({
        user_id: user.id,
        amount_eur,
        eth_amount: ethAmount,
        eth_address: ethAddress,
        derivation_index: derivIndex,
        status: "pending",
        pending_order_id: pendingOrderId,
        expires_at: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      }).select().single();

      if (invErr) return jsonRes({ success: false, error: invErr.message }, 500);

      return jsonRes({
        success: true,
        invoice: {
          id: invoice.id, amount_eur, eth_amount: ethAmount, eth_address: ethAddress,
          eth_eur_rate: ethEurRate, expires_at: invoice.expires_at, status: "pending",
          pending_order_id: pendingOrderId,
        },
      });
    }

    // CHECK PAYMENT
    if (action === "check_payment") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const invoiceId = body.invoice_id;
      if (!invoiceId) return jsonRes({ success: false, error: "invoice_id requis" });

      const { data: invoice } = await supabase.from("eth_invoices").select("*").eq("id", invoiceId).eq("user_id", user.id).maybeSingle();
      if (!invoice) return jsonRes({ success: false, error: "Facture introuvable" });

      if (invoice.status === "confirmed") return jsonRes({ success: true, status: "confirmed", confirmations: invoice.confirmations, txid: invoice.txid });
      if (invoice.status === "expired") return jsonRes({ success: true, status: "expired" });

      if (new Date(invoice.expires_at) < new Date() && invoice.status === "pending") {
        const { data: expired, error } = await supabase.from("eth_invoices").update({ status: "expired" }).eq("id", invoice.id).eq("status", "pending").is("txid", null).select("id").maybeSingle();
        if (error) return jsonRes({ success: false, error: "Expiration non vérifiée" }, 500);
        if (expired) return jsonRes({ success: true, status: "expired" });
        const { data: current } = await supabase.from("eth_invoices").select("status, txid, confirmations").eq("id", invoice.id).maybeSingle();
        return jsonRes({ success: !!current, ...current });
      }

      const addr = invoice.eth_address;
      const expectedWei = BigInt(Math.round(parseFloat(invoice.eth_amount) * 1e18));
      const tolerance = expectedWei * 2n / 100n; // 2% tolerance

      try {
        const res = await fetch(`${ETH_API}/addresses/${addr}/transactions?filter=to%20%7C%20from`);
        if (!res.ok) return jsonRes({ success: true, status: "pending", confirmations: 0 });

        const data = await res.json();
        const txs = data.items || [];

        for (const tx of txs) {
          const toAddr = tx.to?.hash?.toLowerCase() || "";
          if (toAddr !== addr.toLowerCase()) continue;

          const valueWei = BigInt(tx.value || "0");
          if (valueWei >= expectedWei - tolerance) {
            const confirmations = tx.confirmations || 0;

            if (confirmations >= 1 && tx.status === "ok") {
              const expectedFullWei = BigInt(Math.round(parseFloat(invoice.eth_amount) * 1e18));
              if (invoice.pending_order_id && valueWei < expectedFullWei) {
                return jsonRes({ success: true, status: "underpaid", confirmations });
              }
              const ethEurRate = await getEthEurRate();
              const actualEthReceived = Number(valueWei) / 1e18;
              const eurReceived = invoice.pending_order_id
                ? Number(invoice.amount_eur)
                : parseFloat((actualEthReceived * ethEurRate).toFixed(2));

              const { data: rpcRes, error: rpcErr } = await supabase.rpc("confirm_eth_invoice", {
                p_invoice_id: invoice.id,
                p_txid: tx.hash,
                p_confirmations: confirmations,
                p_amount_eur: eurReceived,
              });
              if (rpcErr) return jsonRes({ success: false, error: rpcErr.message }, 500);
              const result = (rpcRes as any)?.result;
              if (result === "wallet_credited") {
                notifyUser(user.id, "wallet_credited", {
                  amount: eurReceived.toFixed(2),
                  new_balance: Number((rpcRes as any).new_balance).toFixed(2),
                }, {
                  text: "👤 Voir mon profil",
                  url: `${siteBaseUrl()}/?tab=contact`,
                });
                return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.hash, eur_credited: eurReceived });
              }
              if (result === "order_paid") {
                notifyUser(user.id, "order_paid" as any, {
                  amount: eurReceived.toFixed(2), order_id: invoice.pending_order_id,
                });
                triggerBitrefillFulfill(invoice.pending_order_id);
                triggerKinguinFulfill(invoice.pending_order_id);
                await autoForwardPaidOrder(supabase as any, invoice.pending_order_id);
                return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.hash, eur_credited: eurReceived, order_id: invoice.pending_order_id });
              }
              if (result === "already_confirmed" || result === "order_already_paid") return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.hash });
              return jsonRes({ success: false, error: "Confirmation non enregistrée" }, 409);
            }

            await supabase.from("eth_invoices").update({ txid: tx.hash, confirmations }).eq("id", invoice.id).in("status", ["pending", "detected"]);
            return jsonRes({ success: true, status: "detected", confirmations, txid: tx.hash });

          }
        }
      } catch {}

      return jsonRes({ success: true, status: "pending", confirmations: 0 });
    }

    // GET PENDING INVOICE
    if (action === "get_pending") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: pending } = await supabase
        .from("eth_invoices")
        .select("id, amount_eur, eth_amount, eth_address, status, created_at, expires_at, txid, confirmations, pending_order_id")
        .eq("user_id", user.id)
        .in("status", ["pending", "detected"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!pending) return jsonRes({ success: true, invoice: null });

      // Auto re-check on-chain so a tx confirmed while the dialog was closed gets credited.
      try {
        const addr = pending.eth_address;
        const expectedWei = BigInt(Math.round(parseFloat(pending.eth_amount) * 1e18));
        const tolerance = expectedWei * 2n / 100n;
        const res = await fetch(`${ETH_API}/addresses/${addr}/transactions?filter=to%20%7C%20from`);
        if (res.ok) {
          const data = await res.json();
          const txs = data.items || [];
          for (const tx of txs) {
            const toAddr = tx.to?.hash?.toLowerCase() || "";
            if (toAddr !== addr.toLowerCase()) continue;
            const valueWei = BigInt(tx.value || "0");
            if (valueWei >= expectedWei - tolerance) {
              const confirmations = tx.confirmations || 0;
              if (confirmations >= 1 && tx.status === "ok") {
                const expectedFullWei = BigInt(Math.round(parseFloat(pending.eth_amount) * 1e18));
                if (pending.pending_order_id && valueWei < expectedFullWei) {
                  await supabase.from("eth_invoices").update({ txid: tx.hash, confirmations }).eq("id", pending.id).in("status", ["pending", "detected"]);
                  break;
                }
                const ethEurRate = await getEthEurRate();
                const actualEthReceived = Number(valueWei) / 1e18;
                const eurReceived = pending.pending_order_id
                  ? Number(pending.amount_eur)
                  : parseFloat((actualEthReceived * ethEurRate).toFixed(2));
                const { data: rpcRes, error: rpcErr } = await supabase.rpc("confirm_eth_invoice", {
                  p_invoice_id: pending.id,
                  p_txid: tx.hash,
                  p_confirmations: confirmations,
                  p_amount_eur: eurReceived,
                });
                if (rpcErr) return jsonRes({ success: false, error: "Confirmation indisponible" }, 500);
                const result = (rpcRes as any)?.result;
                if (result === "wallet_credited") {
                  notifyUser(user.id, "wallet_credited", {
                    amount: eurReceived.toFixed(2),
                    new_balance: Number((rpcRes as any).new_balance).toFixed(2),
                  }, {
                    text: "👤 Voir mon profil",
                    url: `${siteBaseUrl()}/?tab=contact`,
                  });
                } else if (result === "order_paid") {
                  notifyUser(user.id, "order_paid" as any, {
                    amount: eurReceived.toFixed(2), order_id: pending.pending_order_id,
                  });
                  triggerBitrefillFulfill(pending.pending_order_id);
                  triggerKinguinFulfill(pending.pending_order_id);
                  await autoForwardPaidOrder(supabase as any, pending.pending_order_id);
                }
                if (["wallet_credited", "order_paid", "already_confirmed", "order_already_paid"].includes(result)) return jsonRes({ success: true, invoice: null });
                return jsonRes({ success: false, error: "Confirmation non enregistrée" }, 409);
              } else {
                await supabase.from("eth_invoices").update({ txid: tx.hash, confirmations }).eq("id", pending.id).in("status", ["pending", "detected"]);
              }
              break;
            }

          }
        }
      } catch {}

      if (new Date(pending.expires_at) < new Date()) return jsonRes({ success: true, invoice: null });
      return jsonRes({ success: true, invoice: pending });
    }

    // CANCEL INVOICE
    if (action === "cancel_invoice") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const invoiceId = body.invoice_id;
      if (!invoiceId) return jsonRes({ success: false, error: "invoice_id requis" });

      const { data: inv } = await supabase.from("eth_invoices").select("id, status").eq("id", invoiceId).eq("user_id", user.id).maybeSingle();
      if (!inv) return jsonRes({ success: false, error: "Facture introuvable" });
      if (inv.status === "confirmed") return jsonRes({ success: false, error: "Facture déjà confirmée" });

      const { data: cancelled, error } = await supabase.from("eth_invoices").update({ status: "cancelled" }).eq("id", inv.id).eq("user_id", user.id).eq("status", "pending").is("txid", null).select("id").maybeSingle();
      if (error || !cancelled) return jsonRes({ success: false, error: "Paiement détecté ou confirmé : annulation refusée" }, 409);
      return jsonRes({ success: true });
    }

    // LIST USER INVOICES
    if (action === "list_invoices") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: invoices } = await supabase
        .from("eth_invoices")
        .select("id, amount_eur, eth_amount, eth_address, status, created_at, confirmed_at, txid, confirmations")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20);

      return jsonRes({ success: true, invoices: invoices || [] });
    }

    return jsonRes({ success: false, error: "Action inconnue" });
  } catch (e) {
    return jsonRes({ success: false, error: (e as Error).message }, 500);
  }
}
