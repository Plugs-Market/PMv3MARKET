/**
 * API de facturation TON (Toncoin) — même contrat que `ltc-invoice-api`.
 * Particularité TON : une seule adresse de réception + un memo unique par facture.
 */
import { createClient } from "@supabase/supabase-js";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { siteBaseUrl } from "@/lib/server/notify-admin.server";
import { notifyUser } from "@/lib/server/notify-telegram.server";
import { triggerBitrefillFulfill, triggerKinguinFulfill } from "@/lib/webhooks/fulfill-triggers.server";
import { autoForwardPaidOrder } from "@/lib/server/reseller-forward.server";
import { generateTonMemo, getTonEurRate, tonFindPayment, tonPaymentLink } from "@/lib/wallet/ton-common.server";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status });
}

async function validateUser(supabase: any, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade, balance_eur")
    .eq("id", session.user_id)
    .maybeSingle();
  return user || null;
}

function serialize(inv: any, rate: number) {
  return {
    id: inv.id,
    amount_eur: Number(inv.amount_eur),
    ton_amount: inv.ton_amount,
    ton_address: inv.ton_address,
    memo: inv.memo,
    ton_eur_rate: rate || Number(inv.ton_eur_rate) || 0,
    payment_link: tonPaymentLink(inv.ton_address, inv.ton_amount, inv.memo),
    expires_at: inv.expires_at,
    status: inv.status,
    pending_order_id: inv.pending_order_id ?? null,
  };
}

async function settle(supabase: any, invoice: any, user: any, txid: string, confirmations: number) {
  const rate = await getTonEurRate();
  const eurReceived = invoice.pending_order_id
    ? Number(invoice.amount_eur)
    : parseFloat((Number(invoice.ton_amount) * rate).toFixed(2));

  const { data: rpcRes, error: rpcErr } = await supabase.rpc("confirm_ton_invoice", {
    p_invoice_id: invoice.id,
    p_txid: txid,
    p_confirmations: confirmations,
    p_amount_eur: eurReceived,
  });
  if (rpcErr) return { error: rpcErr.message };

  const result = (rpcRes as any)?.result;
  if (result === "wallet_credited") {
    notifyUser(user.id, "wallet_credited", {
      amount: eurReceived.toFixed(2),
      new_balance: Number((rpcRes as any).new_balance).toFixed(2),
    }, { text: "👤 Voir mon profil", url: `${siteBaseUrl()}/?tab=contact` });
  } else if (result === "order_paid") {
    notifyUser(user.id, "order_paid" as any, {
      amount: eurReceived.toFixed(2),
      order_id: invoice.pending_order_id,
    });
    triggerBitrefillFulfill(invoice.pending_order_id);
    triggerKinguinFulfill(invoice.pending_order_id);
    await autoForwardPaidOrder(supabase as any, invoice.pending_order_id);
  }
  return { eurReceived, result };
}

export async function handleTonInvoiceApi(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient<any>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!);
    const body = await req.json();
    const { action, session_token } = body;

    if (action === "create_invoice") {

      if ((await import("@/lib/shop/retired-payment-methods")).RETIRED_PAYMENT_METHODS.length > 0) return jsonRes({ success: false, error: "Ce moyen de paiement a été retiré, utilisez v2 PAY" }, 410);
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: pm } = await supabase.from("payment_methods").select("is_enabled").eq("code", "ton").maybeSingle();
      if (!pm?.is_enabled) return jsonRes({ success: false, error: "Mode de paiement TON désactivé" }, 403);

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
          .from("ton_invoices")
          .select("*")
          .eq("pending_order_id", pendingOrderId)
          .in("status", ["pending", "detected", "confirmed"])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existing) {
          if (existing.status === "confirmed") return jsonRes({ success: false, error: "Commande déjà payée" }, 400);
          if (new Date(existing.expires_at) > new Date()) {
            return jsonRes({ success: true, invoice: serialize(existing, await getTonEurRate()) });
          }
          await supabase.from("ton_invoices").update({ status: "expired" }).eq("id", existing.id);
        }
      } else {
        amount_eur = parseFloat(body.amount_eur);
      }

      if (!amount_eur || amount_eur < 1 || amount_eur > 10000) {
        return jsonRes({ success: false, error: "Montant invalide (1-10000€)" });
      }

      const { data: wallet } = await supabase.from("ton_wallet").select("address").eq("id", 1).maybeSingle();
      if (!wallet?.address) return jsonRes({ success: false, error: "Aucun wallet TON configuré" });

      const rate = await getTonEurRate();
      if (!rate) return jsonRes({ success: false, error: "Impossible de récupérer le cours TON/EUR" });
      const tonAmount = (amount_eur / rate).toFixed(6);

      let memo = generateTonMemo();
      for (let i = 0; i < 5; i++) {
        const { data: clash } = await supabase.from("ton_invoices").select("id").eq("memo", memo).maybeSingle();
        if (!clash) break;
        memo = generateTonMemo();
      }

      const { data: invoice, error: invErr } = await supabase
        .from("ton_invoices")
        .insert({
          user_id: user.id,
          amount_eur,
          ton_amount: tonAmount,
          ton_address: wallet.address,
          ton_eur_rate: rate,
          memo,
          status: "pending",
          pending_order_id: pendingOrderId,
          expires_at: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
        })
        .select()
        .single();

      if (invErr) return jsonRes({ success: false, error: invErr.message }, 500);
      return jsonRes({ success: true, invoice: serialize(invoice, rate) });
    }

    if (action === "check_payment") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const invoiceId = body.invoice_id;
      if (!invoiceId) return jsonRes({ success: false, error: "invoice_id requis" });

      const { data: invoice } = await supabase
        .from("ton_invoices")
        .select("*")
        .eq("id", invoiceId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!invoice) return jsonRes({ success: false, error: "Facture introuvable" });

      if (invoice.status === "confirmed") {
        return jsonRes({ success: true, status: "confirmed", confirmations: invoice.confirmations, txid: invoice.txid });
      }
      if (invoice.status === "expired") return jsonRes({ success: true, status: "expired" });
      if (new Date(invoice.expires_at) < new Date() && invoice.status === "pending") {
        await supabase.from("ton_invoices").update({ status: "expired" }).eq("id", invoice.id);
        return jsonRes({ success: true, status: "expired" });
      }

      const found = await tonFindPayment(invoice.ton_address, invoice.memo, Number(invoice.ton_amount));
      if (!found) return jsonRes({ success: true, status: "pending", confirmations: 0 });

      const settled = await settle(supabase, invoice, user, found.hash, found.confirmations);
      if ((settled as any).error) return jsonRes({ success: false, error: (settled as any).error }, 500);

      return jsonRes({
        success: true,
        status: "confirmed",
        confirmations: found.confirmations,
        txid: found.hash,
        eur_credited: (settled as any).eurReceived,
        order_id: invoice.pending_order_id ?? undefined,
      });
    }

    if (action === "get_pending") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: pending } = await supabase
        .from("ton_invoices")
        .select("*")
        .eq("user_id", user.id)
        .in("status", ["pending", "detected"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!pending) return jsonRes({ success: true, invoice: null });

      try {
        const found = await tonFindPayment(pending.ton_address, pending.memo, Number(pending.ton_amount));
        if (found) {
          await settle(supabase, pending, user, found.hash, found.confirmations);
          return jsonRes({ success: true, invoice: null });
        }
      } catch { /* ignore */ }

      if (new Date(pending.expires_at) < new Date()) return jsonRes({ success: true, invoice: null });
      return jsonRes({ success: true, invoice: serialize(pending, Number(pending.ton_eur_rate) || 0) });
    }

    if (action === "cancel_invoice") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const invoiceId = body.invoice_id;
      if (!invoiceId) return jsonRes({ success: false, error: "invoice_id requis" });

      const { data: inv } = await supabase
        .from("ton_invoices")
        .select("id, status")
        .eq("id", invoiceId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!inv) return jsonRes({ success: false, error: "Facture introuvable" });
      if (inv.status === "confirmed") return jsonRes({ success: false, error: "Facture déjà confirmée" });

      await supabase.from("ton_invoices").update({ status: "cancelled" }).eq("id", inv.id);
      return jsonRes({ success: true });
    }

    if (action === "list_invoices") {
      const user = await validateUser(supabase, session_token);
      if (!user) return jsonRes({ success: false, error: "Non autorisé" }, 401);

      const { data: invoices } = await supabase
        .from("ton_invoices")
        .select("id, amount_eur, ton_amount, ton_address, memo, status, created_at, confirmed_at, txid, confirmations")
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
