import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { notifyUser } from "../_shared/notify-user.ts";
import * as bip39 from "https://esm.sh/bip39@3.1.0";
import { HDKey } from "https://esm.sh/@scure/bip32@1.3.3";
import * as btc from "https://esm.sh/@scure/btc-signer@1.2.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// --- AES decrypt ---
function hexToBytes(h: string): Uint8Array {
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < h.length; i += 2) bytes[i / 2] = parseInt(h.substring(i, i + 2), 16);
  return bytes;
}
function base64ToBytes(b64: string): Uint8Array {
  const b = atob(b64);
  const bytes = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
  return bytes;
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
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function validateUser(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase.from("session_tokens").select("user_id, expires_at").eq("token_hash", tokenHash).maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase.from("app_users").select("id, username, grade, balance_eur").eq("id", session.user_id).maybeSingle();
  return user || null;
}

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
}

async function getBtcEurRate(): Promise<number> {
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur");
    if (!res.ok) throw new Error("CoinGecko API error");
    const data = await res.json();
    return data.bitcoin.eur;
  } catch {
    // Fallback: try blockchain.info
    const res2 = await fetch("https://blockchain.info/ticker");
    const data2 = await res2.json();
    return data2.EUR.last;
  }
}

async function deriveAddress(mnemonic: string, index: number): Promise<string> {
  const seed = await bip39.mnemonicToSeed(mnemonic);
  const master = HDKey.fromMasterSeed(seed);
  const child = master.derive(`m/84'/0'/0'/0/${index}`);
  return btc.p2wpkh(child.publicKey!).address!;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json();
    const { action, session_token } = body;

    // CREATE INVOICE
    if (action === "create_invoice") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: pm } = await supabase.from("payment_methods").select("is_enabled").eq("code", "btc").maybeSingle();
      if (!pm?.is_enabled) return jsonRes({ success: false, error: "Mode de paiement BTC désactivé" }, 403);

      // Optional: link this invoice to a pending order (cart checkout)
      // SECURITY: when a pending_order_id is provided, derive amount_eur from the order
      // total stored server-side, never trust client-provided amount.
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
        // Reuse existing active invoice if any (resume payment flow)
        const { data: existing } = await supabase
          .from("invoices")
          .select("id, amount_eur, btc_amount, btc_address, expires_at, status, pending_order_id")
          .eq("pending_order_id", pendingOrderId)
          .in("status", ["pending", "confirmed"])
          .order("created_at", { ascending: false })
          .maybeSingle();
        if (existing) {
          if (existing.status === "confirmed") {
            return jsonRes({ success: false, error: "Commande déjà payée" }, 400);
          }
          // Pending: reuse if not expired, else allow creating a new one
          if (new Date(existing.expires_at) > new Date()) {
            const btcEurRateNow = await getBtcEurRate();
            return jsonRes({
              success: true,
              invoice: {
                id: existing.id,
                amount_eur: Number(existing.amount_eur),
                btc_amount: existing.btc_amount,
                btc_address: existing.btc_address,
                btc_eur_rate: btcEurRateNow,
                expires_at: existing.expires_at,
                status: "pending",
                pending_order_id: pendingOrderId,
              },
            });
          }
          // Mark expired so a new one can be created
          await supabase.from("invoices").update({ status: "expired" }).eq("id", existing.id);
        }
      } else {
        amount_eur = parseFloat(body.amount_eur);
      }
      if (!amount_eur || amount_eur < 1 || amount_eur > 10000) {
        return jsonRes({ success: false, error: "Montant invalide (1-10000€)" });
      }

      // Check wallet exists
      const { data: wallet } = await supabase.from("bitcoin_wallet").select("seed_encrypted, next_derivation_index").eq("id", 1).maybeSingle();
      if (!wallet?.seed_encrypted) return jsonRes({ success: false, error: "Aucun wallet configuré" });

      // Get BTC/EUR rate
      const btcEurRate = await getBtcEurRate();
      const btcAmount = (amount_eur / btcEurRate).toFixed(8);

      // Derive unique address
      const mnemonic = await decryptAES(wallet.seed_encrypted);
      const derivIndex = wallet.next_derivation_index || 1;
      const btcAddress = await deriveAddress(mnemonic, derivIndex);

      // Increment derivation index
      await supabase.from("bitcoin_wallet").update({ next_derivation_index: derivIndex + 1 }).eq("id", 1);

      // Create invoice
      const { data: invoice, error: invErr } = await supabase.from("invoices").insert({
        user_id: user.id,
        amount_eur,
        btc_amount: btcAmount,
        btc_address: btcAddress,
        derivation_index: derivIndex,
        status: "pending",
        pending_order_id: pendingOrderId,
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      }).select().single();

      if (invErr) return jsonRes({ success: false, error: invErr.message }, 500);

      return jsonRes({
        success: true,
        invoice: {
          id: invoice.id,
          amount_eur,
          btc_amount: btcAmount,
          btc_address: btcAddress,
          btc_eur_rate: btcEurRate,
          expires_at: invoice.expires_at,
          status: "pending",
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

      const { data: invoice } = await supabase.from("invoices").select("*").eq("id", invoiceId).eq("user_id", user.id).maybeSingle();
      if (!invoice) return jsonRes({ success: false, error: "Facture introuvable" });

      if (invoice.status === "confirmed") {
        return jsonRes({ success: true, status: "confirmed", confirmations: invoice.confirmations, txid: invoice.txid });
      }

      if (invoice.status === "expired") {
        return jsonRes({ success: true, status: "expired" });
      }

      // Check if expired
      if (new Date(invoice.expires_at) < new Date() && invoice.status === "pending") {
        await supabase.from("invoices").update({ status: "expired" }).eq("id", invoice.id);
        return jsonRes({ success: true, status: "expired" });
      }

      // Query Blockstream API for the address
      const addr = invoice.btc_address;
      let tipHeight = 0;
      try {
        const tipRes = await fetch("https://blockstream.info/api/blocks/tip/height");
        if (tipRes.ok) tipHeight = parseInt(await tipRes.text(), 10);
      } catch {}

      try {
        const res = await fetch(`https://blockstream.info/api/address/${addr}/txs`);
        if (!res.ok) return jsonRes({ success: true, status: "pending", confirmations: 0 });

        const txs = await res.json();
        const expectedSats = Math.round(parseFloat(invoice.btc_amount) * 1e8);
        const tolerance = Math.max(expectedSats * 0.02, 1000); // 2% tolerance or 1000 sats min

        for (const tx of txs) {
          // Check if any output sends to our address with roughly the right amount
          let receivedSats = 0;
          for (const vout of tx.vout || []) {
            if (vout.scriptpubkey_address === addr) {
              receivedSats += vout.value || 0;
            }
          }

          if (receivedSats >= expectedSats - tolerance) {
            const confirmed = tx.status?.confirmed || false;
            const blockHeight = tx.status?.block_height || 0;
            const confirmations = confirmed && tipHeight > 0 ? tipHeight - blockHeight + 1 : 0;

            if (confirmations >= 1) {
              // Get current BTC/EUR rate for crediting
              const btcEurRate = await getBtcEurRate();
              const actualBtcReceived = receivedSats / 1e8;
              const eurReceived = parseFloat((actualBtcReceived * btcEurRate).toFixed(2));

              if (invoice.pending_order_id) {
                // CART CHECKOUT FLOW: require FULL payment (no tolerance) and verify
                // it covers the invoice amount in EUR using the rate at invoice creation.
                const expectedFullSats = Math.round(parseFloat(invoice.btc_amount) * 1e8);
                if (receivedSats < expectedFullSats) {
                  return jsonRes({ success: true, status: "underpaid", confirmations, received_sats: receivedSats, expected_sats: expectedFullSats });
                }

                // Atomic claim: only the request that flips the status confirms the order.
                const { data: claimed } = await supabase.from("invoices").update({
                  status: "confirmed",
                  txid: tx.txid,
                  confirmations,
                  confirmed_at: new Date().toISOString(),
                  amount_eur: eurReceived,
                })
                  .eq("id", invoice.id)
                  .in("status", ["pending", "detected"])
                  .select("id");

                if (!claimed || claimed.length === 0) {
                  // Another concurrent request already confirmed this invoice.
                  return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.txid });
                }

                await supabase.from("orders")
                  .update({ status: "payee" })
                  .eq("id", invoice.pending_order_id);

                notifyUser(supabase, user.id, "order_paid" as any, {
                  amount: eurReceived.toFixed(2),
                  order_id: invoice.pending_order_id,
                });

                return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.txid, eur_credited: eurReceived, order_id: invoice.pending_order_id });
              }

              // RECHARGE FLOW: atomically claim the invoice before crediting the balance.
              const { data: claimedRecharge } = await supabase.from("invoices").update({
                status: "confirmed",
                txid: tx.txid,
                confirmations,
                confirmed_at: new Date().toISOString(),
                amount_eur: eurReceived,
              })
                .eq("id", invoice.id)
                .in("status", ["pending", "detected"])
                .select("id");

              if (!claimedRecharge || claimedRecharge.length === 0) {
                // Another concurrent call already confirmed and credited this invoice.
                return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.txid });
              }

              // Re-read the latest balance to avoid stale-read overwrites.
              const { data: freshUser } = await supabase
                .from("app_users").select("balance_eur").eq("id", user.id).maybeSingle();
              const currentBalance = Number(freshUser?.balance_eur ?? user.balance_eur);
              const newBalance = currentBalance + eurReceived;
              await supabase.from("app_users").update({
                balance_eur: newBalance,
              }).eq("id", user.id);

              notifyUser(supabase, user.id, "wallet_credited", {
                amount: eurReceived.toFixed(2),
                new_balance: newBalance.toFixed(2),
              });

              return jsonRes({ success: true, status: "confirmed", confirmations, txid: tx.txid, eur_credited: eurReceived });
            }

            await supabase.from("invoices").update({ txid: tx.txid, confirmations }).eq("id", invoice.id);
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
        .from("invoices")
        .select("id, amount_eur, btc_amount, btc_address, status, created_at, expires_at, txid, confirmations, pending_order_id")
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
          const tipRes = await fetch("https://blockstream.info/api/blocks/tip/height");
          if (tipRes.ok) tipHeight = parseInt(await tipRes.text(), 10);
        } catch {}
        const res = await fetch(`https://blockstream.info/api/address/${pending.btc_address}/txs`);
        if (res.ok) {
          const txs = await res.json();
          const expectedSats = Math.round(parseFloat(pending.btc_amount) * 1e8);
          const tolerance = Math.max(expectedSats * 0.02, 1000);
          for (const tx of txs) {
            let receivedSats = 0;
            for (const vout of tx.vout || []) {
              if (vout.scriptpubkey_address === pending.btc_address) receivedSats += vout.value || 0;
            }
            if (receivedSats >= expectedSats - tolerance) {
              const confirmed = tx.status?.confirmed || false;
              const blockHeight = tx.status?.block_height || 0;
              const confirmations = confirmed && tipHeight > 0 ? tipHeight - blockHeight + 1 : 0;
              if (confirmations >= 1) {
                const btcEurRate = await getBtcEurRate();
                const eurReceived = parseFloat(((receivedSats / 1e8) * btcEurRate).toFixed(2));
                if (pending.pending_order_id) {
                  const expectedFullSats = Math.round(parseFloat(pending.btc_amount) * 1e8);
                  if (receivedSats >= expectedFullSats) {
                    await supabase.from("orders").update({ status: "payee" }).eq("id", pending.pending_order_id);
                    await supabase.from("invoices").update({
                      status: "confirmed", txid: tx.txid, confirmations,
                      confirmed_at: new Date().toISOString(), amount_eur: eurReceived,
                    }).eq("id", pending.id);
                    notifyUser(supabase, user.id, "order_paid" as any, {
                      amount: eurReceived.toFixed(2), order_id: pending.pending_order_id,
                    });
                  }
                } else {
                  const newBalance = Number(user.balance_eur) + eurReceived;
                  await supabase.from("app_users").update({ balance_eur: newBalance }).eq("id", user.id);
                  await supabase.from("invoices").update({
                    status: "confirmed", txid: tx.txid, confirmations,
                    confirmed_at: new Date().toISOString(), amount_eur: eurReceived,
                  }).eq("id", pending.id);
                  notifyUser(supabase, user.id, "wallet_credited", {
                    amount: eurReceived.toFixed(2), new_balance: newBalance.toFixed(2),
                  });
                }
                return jsonRes({ success: true, invoice: null });
              } else {
                await supabase.from("invoices").update({ txid: tx.txid, confirmations }).eq("id", pending.id);
              }
              break;
            }
          }
        }
      } catch {}

      if (new Date(pending.expires_at) < new Date()) {
        return jsonRes({ success: true, invoice: null });
      }
      return jsonRes({ success: true, invoice: pending });
    }

    // CANCEL INVOICE
    if (action === "cancel_invoice") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const invoiceId = body.invoice_id;
      if (!invoiceId) return jsonRes({ success: false, error: "invoice_id requis" });

      const { data: inv } = await supabase.from("invoices").select("id, status").eq("id", invoiceId).eq("user_id", user.id).maybeSingle();
      if (!inv) return jsonRes({ success: false, error: "Facture introuvable" });
      if (inv.status === "confirmed") return jsonRes({ success: false, error: "Facture déjà confirmée" });

      await supabase.from("invoices").update({ status: "cancelled" }).eq("id", inv.id);
      return jsonRes({ success: true });
    }

    // LIST USER INVOICES
    if (action === "list_invoices") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: invoices } = await supabase
        .from("invoices")
        .select("id, amount_eur, btc_amount, btc_address, status, created_at, confirmed_at, txid, confirmations")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20);

      return jsonRes({ success: true, invoices: invoices || [] });
    }

    return jsonRes({ success: false, error: "Action inconnue" });
  } catch (e) {
    return jsonRes({ success: false, error: (e as Error).message }, 500);
  }
});
