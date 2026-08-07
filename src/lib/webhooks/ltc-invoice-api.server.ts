import { createClient } from "@supabase/supabase-js";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { SITE_BASE_URL } from "@/lib/webhooks/site-url.server";
import { notifyUser } from "@/lib/server/notify-telegram.server";
import { triggerBitrefillFulfill } from "@/lib/webhooks/fulfill-triggers.server";
import { triggerKinguinFulfill } from "@/lib/webhooks/fulfill-triggers.server";
import { autoForwardPaidOrder } from "@/lib/server/reseller-forward.server";
import * as bip39 from "bip39";
import { HDKey } from "@scure/bip32";
import * as btc from "@scure/btc-signer";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const LITECOIN = { bech32: "ltc", pubKeyHash: 0x30, scriptHash: 0x32, wif: 0xb0 };
const LTC_API = "https://litecoinspace.org/api";

// --- AES decrypt ---
function hexToBytes(h: string): Uint8Array {
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < h.length; i += 2) bytes[i / 2] = parseInt(h.substring(i, i + 2), 16);
  return bytes;
}
function base64ToBytes(b64: string): Uint8Array {
  const b = atob(b64); const bytes = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i); return bytes;
}

let _cachedKey: CryptoKey | null = null;
async function getAESKey(): Promise<CryptoKey> {
  if (_cachedKey) return _cachedKey;
  const keyHex = process.env["AES_ENCRYPTION_KEY"];
  if (!keyHex) throw new Error("AES_ENCRYPTION_KEY not set");
  let keyBytes: Uint8Array;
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

async function validateUser(supabase: ReturnType<typeof createClient>, token: string | null) {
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

async function getLtcEurRate(): Promise<number> {
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=litecoin&vs_currencies=eur");
    if (!res.ok) throw new Error("CoinGecko error");
    const data = await res.json();
    return data.litecoin.eur;
  } catch {
    // Fallback
    try {
      const res2 = await fetch("https://api.coinpaprika.com/v1/tickers/ltc-litecoin?quotes=EUR");
      const data2 = await res2.json();
      return data2.quotes?.EUR?.price || 0;
    } catch { return 0; }
  }
}

async function deriveLtcAddr(mnemonic: string, index: number): Promise<string> {
  const seed = await bip39.mnemonicToSeed(mnemonic);
  const master = HDKey.fromMasterSeed(seed);
  const child = master.derive(`m/84'/2'/0'/0/${index}`);
  return btc.p2wpkh(child.publicKey!, LITECOIN).address!;
}

export async function handleLtcInvoiceApi(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
    const body = await req.json();
    const { action, session_token } = body;

    // CREATE INVOICE
    if (action === "create_invoice") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: pm } = await supabase.from("payment_methods").select("is_enabled").eq("code", "ltc").maybeSingle();
      if (!pm?.is_enabled) return jsonRes({ success: false, error: "Mode de paiement LTC désactivé" }, 403);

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
          .from("ltc_invoices")
          .select("id, amount_eur, ltc_amount, ltc_address, expires_at, status, pending_order_id")
          .eq("pending_order_id", pendingOrderId)
          .in("status", ["pending", "confirmed"])
          .order("created_at", { ascending: false })
          .maybeSingle();
        if (existing) {
          if (existing.status === "confirmed") {
            return jsonRes({ success: false, error: "Commande déjà payée" }, 400);
          }
          if (new Date(existing.expires_at) > new Date()) {
            const ltcEurRateNow = await getLtcEurRate();
            return jsonRes({
              success: true,
              invoice: {
                id: existing.id,
                amount_eur: Number(existing.amount_eur),
                ltc_amount: existing.ltc_amount,
                ltc_address: existing.ltc_address,
                ltc_eur_rate: ltcEurRateNow,
                expires_at: existing.expires_at,
                status: "pending",
                pending_order_id: pendingOrderId,
              },
            });
          }
          await supabase.from("ltc_invoices").update({ status: "expired" }).eq("id", existing.id);
        }
      } else {
        amount_eur = parseFloat(body.amount_eur);
      }
      if (!amount_eur || amount_eur < 1 || amount_eur > 10000) return jsonRes({ success: false, error: "Montant invalide (1-10000€)" });

      const { data: wallet } = await supabase.from("litecoin_wallet").select("seed_encrypted, next_derivation_index").eq("id", 1).maybeSingle();
      if (!wallet?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet LTC configuré" });

      const ltcEurRate = await getLtcEurRate();
      if (!ltcEurRate) return jsonRes({ success: false, error: "Impossible de récupérer le cours LTC/EUR" });
      const ltcAmount = (amount_eur / ltcEurRate).toFixed(8);

      const mnemonic = await decryptAES(wallet.seed_encrypted);
      const derivIndex = wallet.next_derivation_index || 1;
      const ltcAddress = await deriveLtcAddr(mnemonic, derivIndex);

      await supabase.from("litecoin_wallet").update({ next_derivation_index: derivIndex + 1 }).eq("id", 1);

      const { data: invoice, error: invErr } = await supabase.from("ltc_invoices").insert({
        user_id: user.id,
        amount_eur,
        ltc_amount: ltcAmount,
        ltc_address: ltcAddress,
        derivation_index: derivIndex,
        status: "pending",
        pending_order_id: pendingOrderId,
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      }).select().single();

      if (invErr) return jsonRes({ success: false, error: invErr.message }, 500);

      return jsonRes({
        success: true,
        invoice: {
          id: invoice.id, amount_eur, ltc_amount: ltcAmount, ltc_address: ltcAddress,
          ltc_eur_rate: ltcEurRate, expires_at: invoice.expires_at, status: "pending",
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

      const { data: invoice } = await supabase.from("ltc_invoices").select("*").eq("id", invoiceId).eq("user_id", user.id).maybeSingle();
      if (!invoice) return jsonRes({ success: false, error: "Facture introuvable" });

      if (invoice.status === "confirmed") return jsonRes({ success: true, status: "confirmed", confirmations: invoice.confirmations, txid: invoice.txid });
      if (invoice.status === "expired") return jsonRes({ success: true, status: "expired" });

      if (new Date(invoice.expires_at) < new Date() && invoice.status === "pending") {
        await supabase.from("ltc_invoices").update({ status: "expired" }).eq("id", invoice.id);
        return jsonRes({ success: true, status: "expired" });
      }

      const addr = invoice.ltc_address;
      let tipHeight = 0;
      try {
        const tipRes = await fetch(`${LTC_API}/blocks/tip/height`);
        if (tipRes.ok) tipHeight = parseInt(await tipRes.text(), 10);
      } catch {}

      try {
        const res = await fetch(`${LTC_API}/address/${addr}/txs`);
        if (!res.ok) return jsonRes({ success: true, status: "pending", confirmations: 0 });

        const txs = await res.json();
        const expectedSats = Math.round(parseFloat(invoice.ltc_amount) * 1e8);
        const tolerance = Math.max(expectedSats * 0.02, 1000);

        for (const tx of txs) {
          let receivedSats = 0;
          for (const vout of tx.vout || []) {
            if (vout.scriptpubkey_address === addr) receivedSats += vout.value || 0;
          }

          if (receivedSats >= expectedSats - tolerance) {
            const confirmed = tx.status?.confirmed || false;
            const blockHeight = tx.status?.block_height || 0;
            const confirmations = confirmed && tipHeight > 0 ? tipHeight - blockHeight + 1 : 0;

            if (confirmations >= 1) {
              const expectedFullSats = Math.round(parseFloat(invoice.ltc_amount) * 1e8);
              if (invoice.pending_order_id && receivedSats < expectedFullSats) {
                return jsonRes({ success: true, status: "underpaid", confirmations, received_sats: receivedSats, expected_sats: expectedFullSats });
              }
              const ltcEurRate = await getLtcEurRate();
              const actualLtcReceived = receivedSats / 1e8;
              const eurReceived = invoice.pending_order_id
                ? Number(invoice.amount_eur)
                : parseFloat((actualLtcReceived * ltcEurRate).toFixed(2));

              const { data: rpcRes, error: rpcErr } = await supabase.rpc("confirm_ltc_invoice", {
                p_invoice_id: invoice.id,
                p_txid: tx.txid,
                p_confirmations: confirmations,
                p_amount_eur: eurReceived,
              });
              if (rpcErr) return jsonRes({ success: false, error: rpcErr.message }, 500);
              const result = (rpcRes as any)?.result;
              if (result === "wallet_credited") {
                notifyUser(supabase, user.id, "wallet_credited", {
                  amount: eurReceived.toFixed(2),
                  new_balance: Number((rpcRes as any).new_balance).toFixed(2),
                }, {
                  text: "👤 Voir mon profil",
                  url: `${SITE_BASE_URL}/?tab=contact`,
                });
                return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.txid, eur_credited: eurReceived });
              }
              if (result === "order_paid") {
                notifyUser(supabase, user.id, "order_paid" as any, {
                  amount: eurReceived.toFixed(2), order_id: invoice.pending_order_id,
                });
                triggerBitrefillFulfill(invoice.pending_order_id);
                triggerKinguinFulfill(invoice.pending_order_id);
                await autoForwardPaidOrder(supabase, invoice.pending_order_id);
                return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.txid, eur_credited: eurReceived, order_id: invoice.pending_order_id });
              }
              return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.txid });
            }

            await supabase.from("ltc_invoices").update({ txid: tx.txid, confirmations }).eq("id", invoice.id);
            return jsonRes({ success: true, status: "detected", confirmations, txid: tx.txid });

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
        .from("ltc_invoices")
        .select("id, amount_eur, ltc_amount, ltc_address, status, created_at, expires_at, txid, confirmations, pending_order_id")
        .eq("user_id", user.id)
        .in("status", ["pending", "detected"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!pending) return jsonRes({ success: true, invoice: null });

      // Auto re-check on-chain so a tx confirmed while the dialog was closed gets credited.
      try {
        let tipHeight = 0;
        try {
          const tipRes = await fetch(`${LTC_API}/blocks/tip/height`);
          if (tipRes.ok) tipHeight = parseInt(await tipRes.text(), 10);
        } catch {}
        const res = await fetch(`${LTC_API}/address/${pending.ltc_address}/txs`);
        if (res.ok) {
          const txs = await res.json();
          const expectedSats = Math.round(parseFloat(pending.ltc_amount) * 1e8);
          const tolerance = Math.max(expectedSats * 0.02, 1000);
          for (const tx of txs) {
            let receivedSats = 0;
            for (const vout of tx.vout || []) {
              if (vout.scriptpubkey_address === pending.ltc_address) receivedSats += vout.value || 0;
            }
            if (receivedSats >= expectedSats - tolerance) {
              const confirmed = tx.status?.confirmed || false;
              const blockHeight = tx.status?.block_height || 0;
              const confirmations = confirmed && tipHeight > 0 ? tipHeight - blockHeight + 1 : 0;
              if (confirmations >= 1) {
                const expectedFullSats = Math.round(parseFloat(pending.ltc_amount) * 1e8);
                if (pending.pending_order_id && receivedSats < expectedFullSats) {
                  await supabase.from("ltc_invoices").update({ txid: tx.txid, confirmations }).eq("id", pending.id);
                  break;
                }
                const ltcEurRate = await getLtcEurRate();
                const eurReceived = pending.pending_order_id
                  ? Number(pending.amount_eur)
                  : parseFloat(((receivedSats / 1e8) * ltcEurRate).toFixed(2));
                const { data: rpcRes } = await supabase.rpc("confirm_ltc_invoice", {
                  p_invoice_id: pending.id,
                  p_txid: tx.txid,
                  p_confirmations: confirmations,
                  p_amount_eur: eurReceived,
                });
                const result = (rpcRes as any)?.result;
                if (result === "wallet_credited") {
                  notifyUser(supabase, user.id, "wallet_credited", {
                    amount: eurReceived.toFixed(2),
                    new_balance: Number((rpcRes as any).new_balance).toFixed(2),
                  }, {
                    text: "👤 Voir mon profil",
                    url: `${SITE_BASE_URL}/?tab=contact`,
                  });
                } else if (result === "order_paid") {
                  notifyUser(supabase, user.id, "order_paid" as any, {
                    amount: eurReceived.toFixed(2), order_id: pending.pending_order_id,
                  });
                  triggerBitrefillFulfill(pending.pending_order_id);
                  triggerKinguinFulfill(pending.pending_order_id);
                  await autoForwardPaidOrder(supabase, pending.pending_order_id);
                }
                return jsonRes({ success: true, invoice: null });
              } else {
                await supabase.from("ltc_invoices").update({ txid: tx.txid, confirmations }).eq("id", pending.id);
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

      const { data: inv } = await supabase.from("ltc_invoices").select("id, status").eq("id", invoiceId).eq("user_id", user.id).maybeSingle();
      if (!inv) return jsonRes({ success: false, error: "Facture introuvable" });
      if (inv.status === "confirmed") return jsonRes({ success: false, error: "Facture déjà confirmée" });

      await supabase.from("ltc_invoices").update({ status: "cancelled" }).eq("id", inv.id);
      return jsonRes({ success: true });
    }

    // LIST USER INVOICES
    if (action === "list_invoices") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: invoices } = await supabase
        .from("ltc_invoices")
        .select("id, amount_eur, ltc_amount, ltc_address, status, created_at, confirmed_at, txid, confirmations")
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
