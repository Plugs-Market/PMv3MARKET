import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { encryptAES } from "../_shared/aes.ts";
import { getApiToken } from "../_shared/api-credentials.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BITREFILL_BASE = "https://api.bitrefill.com/v2";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function authHeaders(): Promise<Record<string, string> | null> {
  const key = await getApiToken("bitrefill");
  if (!key) return null;
  if (key.includes(":") && !key.startsWith("sk_")) {
    return { Authorization: "Basic " + btoa(key) };
  }
  return { Authorization: `Bearer ${key}` };
}

async function brFetch(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: any }> {
  const h = await authHeaders();
  if (!h) return { ok: false, status: 401, body: { error: "BITREFILL_API_KEY non configurée" } };
  const res = await fetch(`${BITREFILL_BASE}${path}`, {
    ...init,
    headers: { ...h, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  let body: any = null;
  try { body = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, body };
}

async function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    // SECURITY: only internal callers (service-role) may trigger fulfillment.
    // Otherwise anyone could POST {order_id} on an unpaid order and receive
    // keys for free.
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";
    const bearer = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (bearer !== serviceKey) {
      return json({ error: "Forbidden" }, 403);
    }

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
    const body = await req.json();
    const orderId: string | undefined = body.order_id;
    if (!orderId) return json({ error: "order_id requis" }, 400);

    // SECURITY: never fulfill an order that is not actually paid.
    const { data: orderCheck } = await supabase
      .from("orders").select("status").eq("id", orderId).maybeSingle();
    if (!orderCheck) return json({ error: "Commande introuvable" }, 404);
    if (!["payee", "livree"].includes(orderCheck.status)) {
      return json({ error: "Commande non payée" }, 403);
    }

    // 1. Fetch order_items, then fetch products separately (no FK relation declared)
    const repostDelivered = body.repost_delivered === true;
    const { data: rawItems, error: itemsErr } = await supabase
      .from("order_items")
      .select("id, product_id, product_name, quantity, price, variant_label, bitrefill_status, bitrefill_invoice_id, bitrefill_delivery")
      .eq("order_id", orderId);
    if (itemsErr) return json({ error: itemsErr.message }, 500);

    const productIds = Array.from(new Set((rawItems || [])
      .map((it: any) => it.product_id)
      .filter((id: any) => id && id !== "00000000-0000-0000-0000-000000000000")));

    let productsById: Record<string, any> = {};
    if (productIds.length > 0) {
      const { data: prods } = await supabase
        .from("products")
        .select("id, bitrefill_product_id, bitrefill_package_id, bitrefill_meta")
        .in("id", productIds);
      for (const p of prods || []) productsById[p.id] = p;
    }

    const items = (rawItems || []).map((it: any) => ({ ...it, products: productsById[it.product_id] || null }));
    const targets = items.filter((it: any) =>
      it.products?.bitrefill_product_id && !it.bitrefill_invoice_id
    );
    const deliveredTargets = repostDelivered
      ? items.filter((it: any) =>
        it.products?.bitrefill_product_id &&
        it.bitrefill_invoice_id &&
        it.bitrefill_delivery &&
        (it.bitrefill_status === "complete" || it.bitrefill_status === "delivered")
      )
      : [];
    console.log("[bitrefill-fulfill] order", orderId, "items", items.length, "targets", targets.length);

    // Fetch the order owner once — needed to attach the delivery ticket
    const { data: orderRow } = await supabase
      .from("orders").select("user_id").eq("id", orderId).maybeSingle();
    const orderUserId: string | null = orderRow?.user_id || null;

    // Helper: ensure a support ticket exists for this order, return its id
    async function ensureTicket(): Promise<string | null> {
      if (!orderUserId) return null;
      const { data: existing } = await supabase
        .from("support_tickets").select("id").eq("order_id", orderId).maybeSingle();
      if (existing?.id) return existing.id;
      const { data: created, error: cErr } = await supabase
        .from("support_tickets")
        .insert({ order_id: orderId, user_id: orderUserId, status: "open" })
        .select("id").single();
      if (cErr) { console.error("[bitrefill-fulfill] ticket create", cErr); return null; }
      return created.id;
    }

    async function postTicketMessage(text: string, opts: { setReplied?: boolean } = {}) {
      const ticketId = await ensureTicket();
      if (!ticketId || !orderUserId) return;
      try {
        const encrypted = await encryptAES(text);
        await supabase.from("ticket_messages").insert({
          ticket_id: ticketId,
          sender_id: orderUserId,
          sender_type: "admin",
          encrypted_content: encrypted,
        });
        const update: any = { updated_at: new Date().toISOString() };
        if (opts.setReplied) update.status = "replied";
        await supabase.from("support_tickets").update(update).eq("id", ticketId);
      } catch (e) {
        console.error("[bitrefill-fulfill] post ticket msg", e);
      }
    }

    async function postDeliveryMessage(productLabel: string, delivery: any) {
      // Bitrefill eSIM payloads expose the activation data in several shapes depending on
      // the operator. We normalize them all here.
      const extra = delivery?.extra_fields || {};
      let code: string | undefined =
        delivery?.code || delivery?.activation_code || delivery?.confirmation_code || extra?.activation_code;
      const pin: string | undefined = delivery?.pin || extra?.pin;
      const link: string | undefined = delivery?.link || delivery?.url;
      let smdp: string | undefined =
        delivery?.sm_dp_plus_address ||
        delivery?.smdp_address ||
        delivery?.smdp ||
        delivery?.smdp_plus ||
        delivery?.dp_address ||
        extra?.sm_dp_plus_address ||
        extra?.smdp_address ||
        extra?.smdp;
      // LPA activation string: prefer explicit fields, then barcode_value (Bitrefill standard),
      // and finally reconstruct from smdp+code.
      let lpa: string | undefined =
        delivery?.lpa ||
        delivery?.lpa_string ||
        (typeof delivery?.barcode_value === "string" && delivery.barcode_value.toUpperCase().startsWith("LPA:")
          ? delivery.barcode_value
          : undefined) ||
        (smdp && code ? `LPA:1$${smdp}$${code}` : undefined);

      // If we got the LPA from barcode_value but smdp wasn't set, derive it (LPA:1$<smdp>$<code>).
      if (lpa && (!smdp || !code)) {
        const parts = lpa.split("$");
        if (parts.length >= 2 && !smdp) smdp = parts[1];
        if (parts.length >= 3 && !code) code = parts[2];
      }

      const iccid: string | undefined = extra?.iccid || delivery?.iccid;
      const profileName: string | undefined = extra?.profileName || extra?.profile_name;

      const lines: string[] = [`🎁 Livraison automatique — ${productLabel}`, ""];
      if (smdp) lines.push(`📡 Adresse SM-DP+ : ${smdp}`);
      if (code) lines.push(`🔑 Code d'activation : ${code}`);
      if (lpa) lines.push(`📲 Chaîne LPA : ${lpa}`);
      if (iccid) lines.push(`🆔 ICCID : ${iccid}`);
      if (profileName) lines.push(`📛 Profil : ${profileName}`);
      if (pin) lines.push(`🔢 PIN : ${pin}`);
      if (link) lines.push(`🔗 Lien : ${link}`);
      if (delivery?.instructions) lines.push("", `ℹ️ ${delivery.instructions}`);
      if (lines.length <= 2) lines.push("✅ Commande livrée. Détails disponibles dans votre commande.");
      lines.push("", "⚠️ Non remboursable. Conservez ces informations en lieu sûr.");
      await postTicketMessage(lines.join("\n"), { setReplied: true });

      // QR code as a second message (scannable depuis les réglages eSIM).
      if (lpa) {
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&margin=10&data=${encodeURIComponent(lpa)}`;
        await postTicketMessage(`[IMAGE]${qrUrl}`);
      }
    }


    async function postPendingMessage(productLabel: string) {
      await postTicketMessage(
        `⏳ Livraison en cours — ${productLabel}\n\nVotre commande est en cours de traitement par notre équipe. ` +
        `Vous recevrez vos informations de livraison ici dans les plus brefs délais.\n\n` +
        `Merci pour votre patience 🙏`
      );
    }


    const results: any[] = [];

    for (const item of deliveredTargets) {
      await postDeliveryMessage(item.product_name || "Produit Bitrefill", item.bitrefill_delivery);
      results.push({ item_id: item.id, status: item.bitrefill_status, delivered: true, reposted: true });
    }

    if (targets.length === 0) return json({ success: true, fulfilled: results.length, results, message: results.length ? "Livraison repostée" : "Rien à livrer" });


    for (const item of targets) {
      const productId = item.products.bitrefill_product_id;
      // Resolve package per variant_label, with multiple matching strategies, falling back to default
      const map: Record<string, string> = (item.products.bitrefill_meta as any)?.variant_packages || {};
      const vl: string = item.variant_label || "";
      // Strip a leading "<group> — " or "<group> - " prefix if present
      const stripped = vl.replace(/^.*?\s[—-]\s/, "").trim();
      const packageId =
        (vl && map[vl]) ||
        (stripped && map[stripped]) ||
        Object.entries(map).find(([k]) => vl && (vl === k || vl.endsWith(k) || vl.includes(k)))?.[1] ||
        item.products.bitrefill_package_id;
      if (!packageId) { results.push({ item_id: item.id, status: "failed", error: "Package introuvable" }); continue; }
      const qty = Math.max(1, Number(item.quantity) || 1);

      try {
        // Mark as pending immediately to avoid double-fulfill on retry
        await supabase.from("order_items")
          .update({ bitrefill_status: "pending" })
          .eq("id", item.id)
          .is("bitrefill_invoice_id", null);

        // 2. Create invoice (auto-pay from Bitrefill balance)
        const inv = await brFetch("/invoices", {
          method: "POST",
          body: JSON.stringify({
            products: [{ product_id: productId, package_id: packageId, quantity: qty }],
            payment_method: "balance",
            auto_pay: true,
          }),
        });
        if (!inv.ok) {
          console.error("[bitrefill-fulfill] invoice fail", inv.status, JSON.stringify(inv.body));
          throw new Error(inv.body?.error?.message || inv.body?.error || `Bitrefill invoice ${inv.status}: ${JSON.stringify(inv.body).slice(0, 200)}`);
        }

        const invoiceData = inv.body?.data || inv.body;
        const invoiceId = invoiceData?.id;
        const orderIds: string[] = (invoiceData?.orders || []).map((o: any) => o.id).filter(Boolean);
        const firstOrderId = orderIds[0] || null;

        await supabase.from("bitrefill_invoices").insert({
          order_item_id: item.id,
          invoice_id: invoiceId,
          order_id: firstOrderId,
          status: invoiceData?.status || "created",
          amount_eur: Number(item.price) || null,
          raw: invoiceData,
        });

        await supabase.from("order_items").update({
          bitrefill_invoice_id: invoiceId,
          bitrefill_order_id: firstOrderId,
          bitrefill_status: invoiceData?.status || "created",
        }).eq("id", item.id);

        // 3. Poll until complete (max ~30s)
        let delivery: any = null;
        let finalStatus = invoiceData?.status || "pending";
        for (let i = 0; i < 12; i++) {
          await sleep(2500);
          const check = firstOrderId
            ? await brFetch(`/orders/${encodeURIComponent(firstOrderId)}`)
            : await brFetch(`/invoices/${encodeURIComponent(invoiceId)}`);
          if (!check.ok) continue;
          const d = check.body?.data || check.body;
          finalStatus = d?.status || finalStatus;
          if (d?.redemption_info || d?.code || finalStatus === "complete" || finalStatus === "delivered") {
            delivery = d?.redemption_info || {
              code: d?.code,
              pin: d?.pin,
              link: d?.link,
              instructions: d?.instructions,
            };
            break;
          }
          if (finalStatus === "failed" || finalStatus === "expired") break;
        }

        await supabase.from("order_items").update({
          bitrefill_status: finalStatus,
          bitrefill_delivery: delivery,
        }).eq("id", item.id);

        await supabase.from("bitrefill_invoices").update({
          status: finalStatus,
          raw: { ...invoiceData, last_check: delivery },
        }).eq("invoice_id", invoiceId);

        // Auto-post redemption details into the order's support ticket
        if (delivery) {
          await postDeliveryMessage(item.product_name || "Produit Bitrefill", delivery);
        } else {
          // Delivered to Bitrefill but no redemption info yet — let the client know
          await postPendingMessage(item.product_name || "Produit Bitrefill");
        }

        results.push({ item_id: item.id, status: finalStatus, delivered: !!delivery });

      } catch (e: any) {
        await supabase.from("order_items").update({ bitrefill_status: "failed" }).eq("id", item.id);
        // Notify the client without exposing internal error details
        await postPendingMessage(item.product_name || "Produit Bitrefill");
        results.push({ item_id: item.id, status: "failed", error: e.message });
      }
    }

    // Auto-promote order to "livree" once every Bitrefill item is delivered
    // and there is no non-Bitrefill item awaiting manual fulfillment.
    try {
      const { data: freshItems } = await supabase
        .from("order_items")
        .select("id, bitrefill_status, bitrefill_invoice_id, bitrefill_delivery, product_id")
        .eq("order_id", orderId);
      const allItems = freshItems || [];
      const bitrefillItems = allItems.filter((it: any) => productsById[it.product_id]?.bitrefill_product_id);
      const nonBitrefill = allItems.filter((it: any) => !productsById[it.product_id]?.bitrefill_product_id);
      const allDelivered = bitrefillItems.length > 0 && bitrefillItems.every((it: any) =>
        it.bitrefill_delivery && (it.bitrefill_status === "complete" || it.bitrefill_status === "delivered")
      );
      if (allDelivered && nonBitrefill.length === 0) {
        const { data: ord } = await supabase.from("orders").select("status").eq("id", orderId).maybeSingle();
        if (ord && (ord.status === "payee" || ord.status === "en_attente")) {
          await supabase.from("orders").update({ status: "livree" }).eq("id", orderId);
          console.log("[bitrefill-fulfill] order", orderId, "→ livree");
        }
      }
    } catch (e) {
      console.error("[bitrefill-fulfill] auto-promote error", e);
    }

    return json({ success: true, fulfilled: results.length, results });
  } catch (e) {
    console.error("[bitrefill-fulfill] error:", e);
    return json({ error: (e as Error).message || "Erreur serveur" }, 500);
  }
});
