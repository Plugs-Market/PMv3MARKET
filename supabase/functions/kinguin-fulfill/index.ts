import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { encryptAES, decryptAES } from "../_shared/aes.ts";
import { getApiToken } from "../_shared/api-credentials.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const KINGUIN_BASE = "https://gateway.kinguin.net";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function authHeaders(): Promise<Record<string, string> | null> {
  const key = await getApiToken("kinguin");
  if (!key) return null;
  return { "X-Api-Key": key };
}

async function kgFetch(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: any }> {
  const h = await authHeaders();
  if (!h) return { ok: false, status: 401, body: { error: "KINGUIN_API_KEY non configurée" } };
  const res = await fetch(`${KINGUIN_BASE}${path}`, {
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
    // Kinguin keys for free.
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
    const repostDelivered = body.repost_delivered === true;

    // SECURITY: never fulfill an order that is not actually paid.
    const { data: orderCheck } = await supabase
      .from("orders").select("status").eq("id", orderId).maybeSingle();
    if (!orderCheck) return json({ error: "Commande introuvable" }, 404);
    if (!["payee", "livree"].includes(orderCheck.status)) {
      return json({ error: "Commande non payée" }, 403);
    }

    // 1. Fetch order_items, then products separately
    const { data: rawItems, error: itemsErr } = await supabase
      .from("order_items")
      .select("id, product_id, product_name, quantity, price, variant_label, kinguin_status, kinguin_order_id, kinguin_delivery")
      .eq("order_id", orderId);
    if (itemsErr) return json({ error: itemsErr.message }, 500);

    const productIds = Array.from(new Set((rawItems || [])
      .map((it: any) => it.product_id)
      .filter((id: any) => id && id !== "00000000-0000-0000-0000-000000000000")));

    let productsById: Record<string, any> = {};
    if (productIds.length > 0) {
      const { data: prods } = await supabase
        .from("products")
        .select("id, kinguin_product_id, kinguin_meta, bitrefill_product_id")
        .in("id", productIds);
      for (const p of prods || []) productsById[p.id] = p;
    }

    // Resolve variant-level Kinguin links (variant.kinguin_product_id takes priority over product's)
    let variantsByProduct: Record<string, any[]> = {};
    if (productIds.length > 0) {
      const { data: vars } = await supabase
        .from("product_variants")
        .select("product_id, label, group_id, kinguin_product_id, kinguin_meta")
        .in("product_id", productIds)
        .not("kinguin_product_id", "is", null);
      const groupIds = Array.from(new Set((vars || []).map((v: any) => v.group_id).filter(Boolean)));
      const groupNamesById: Record<string, string> = {};
      if (groupIds.length > 0) {
        const { data: groups } = await supabase
          .from("product_variant_groups").select("id, name").in("id", groupIds);
        for (const g of groups || []) {
          let n = (g as any).name || "";
          try { n = await decryptAES(n); } catch {}
          groupNamesById[(g as any).id] = (n || "").trim();
        }
      }
      for (const v of vars || []) {
        let lbl = v.label || "";
        try { lbl = await decryptAES(lbl); } catch {}
        const gname = v.group_id ? (groupNamesById[v.group_id] || "") : "";
        const composed = gname ? `${gname} — ${lbl}` : lbl;
        const arr = variantsByProduct[v.product_id] || [];
        arr.push({ ...v, _label_clear: lbl, _composed_label: composed });
        variantsByProduct[v.product_id] = arr;
      }
    }

    function resolveKinguin(it: any): { id: string | null; meta: any } {
      const variants = variantsByProduct[it.product_id] || [];
      if (it.variant_label && variants.length) {
        const target = String(it.variant_label).trim();
        const match = variants.find((v: any) =>
          v._composed_label === target || v._label_clear === target
        );
        if (match?.kinguin_product_id) return { id: match.kinguin_product_id, meta: match.kinguin_meta || null };
      }
      const prod = productsById[it.product_id];
      if (prod?.kinguin_product_id) return { id: prod.kinguin_product_id, meta: prod.kinguin_meta || null };
      return { id: null, meta: null };
    }


    const items = (rawItems || []).map((it: any) => {
      const res = resolveKinguin(it);
      return { ...it, products: productsById[it.product_id] || null, _kinguin_id: res.id, _kinguin_meta: res.meta };
    });
    const targets = items.filter((it: any) => it._kinguin_id && !it.kinguin_order_id);
    const deliveredTargets = repostDelivered
      ? items.filter((it: any) =>
        it._kinguin_id &&
        it.kinguin_order_id &&
        it.kinguin_delivery &&
        (it.kinguin_status === "delivered" || it.kinguin_status === "complete")
      )
      : [];
    console.log("[kinguin-fulfill] order", orderId, "items", items.length, "targets", targets.length);

    // Fetch order owner
    const { data: orderRow } = await supabase
      .from("orders").select("user_id").eq("id", orderId).maybeSingle();
    const orderUserId: string | null = orderRow?.user_id || null;

    async function ensureTicket(): Promise<string | null> {
      if (!orderUserId) return null;
      const { data: existing } = await supabase
        .from("support_tickets").select("id").eq("order_id", orderId).maybeSingle();
      if (existing?.id) return existing.id;
      const { data: created, error: cErr } = await supabase
        .from("support_tickets")
        .insert({ order_id: orderId, user_id: orderUserId, status: "open" })
        .select("id").single();
      if (cErr) { console.error("[kinguin-fulfill] ticket create", cErr); return null; }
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
        console.error("[kinguin-fulfill] post ticket msg", e);
      }
    }

    async function postDeliveryMessage(productLabel: string, delivery: any) {
      // Kinguin delivery shape: { keys: [{ serial, type }], ... } or { serials: [...] }
      const keys: string[] = [];
      if (Array.isArray(delivery?.keys)) {
        for (const k of delivery.keys) {
          if (typeof k === "string") keys.push(k);
          else if (k?.serial) keys.push(k.serial);
          else if (k?.key) keys.push(k.key);
        }
      }
      if (Array.isArray(delivery?.serials)) {
        for (const s of delivery.serials) {
          if (typeof s === "string") keys.push(s);
          else if (s?.serial) keys.push(s.serial);
        }
      }
      if (typeof delivery?.serial === "string") keys.push(delivery.serial);

      const platform: string | undefined = delivery?.platform;
      const region: string | undefined = delivery?.region || delivery?.regionalLimitations;
      const instructions: string | undefined = delivery?.instructions;

      const lines: string[] = [`🎮 Livraison automatique — ${productLabel}`, ""];
      if (platform) lines.push(`🕹 Plateforme : ${platform}`);
      if (region) lines.push(`🌍 Région : ${region}`);
      if (keys.length === 0) {
        lines.push("✅ Commande livrée. Détails disponibles dans votre commande.");
      } else if (keys.length === 1) {
        lines.push(`🔑 Clé : ${keys[0]}`);
      } else {
        lines.push(`🔑 Clés (${keys.length}) :`);
        keys.forEach((k, i) => lines.push(`  ${i + 1}. ${k}`));
      }
      if (instructions) lines.push("", `ℹ️ ${instructions}`);
      lines.push("", "⚠️ Non remboursable. Activez vos clés rapidement et conservez-les en lieu sûr.");
      await postTicketMessage(lines.join("\n"), { setReplied: true });
    }

    async function postPendingMessage(productLabel: string) {
      await postTicketMessage(
        `⏳ Livraison en cours — ${productLabel}\n\nVotre commande est en cours de traitement. ` +
        `Vous recevrez votre clé ici dans les plus brefs délais.\n\nMerci pour votre patience 🙏`
      );
    }

    const results: any[] = [];

    for (const item of deliveredTargets) {
      await postDeliveryMessage(item.product_name || "Produit Kinguin", item.kinguin_delivery);
      results.push({ item_id: item.id, status: item.kinguin_status, delivered: true, reposted: true });
    }

    if (targets.length === 0) {
      return json({ success: true, fulfilled: results.length, results, message: results.length ? "Livraison repostée" : "Rien à livrer" });
    }

    for (const item of targets) {
      const kinguinId = item._kinguin_id;
      const qty = Math.max(1, Number(item.quantity) || 1);

      try {
        // Mark pending to avoid double-fulfill on retry
        await supabase.from("order_items")
          .update({ kinguin_status: "pending" })
          .eq("id", item.id)
          .is("kinguin_order_id", null);

        // 1. Create the Kinguin order
        const createRes = await kgFetch("/esa/api/v1/order", {
          method: "POST",
          body: JSON.stringify({
            products: [{ kinguinId: String(kinguinId), qty, price: Number(item.price) }],
          }),
        });
        if (!createRes.ok) {
          console.error("[kinguin-fulfill] order fail", createRes.status, JSON.stringify(createRes.body));
          throw new Error(createRes.body?.message || createRes.body?.error || `Kinguin order ${createRes.status}`);
        }

        const created = createRes.body || {};
        const kinguinOrderId: string = created.orderId || created.id || "";
        if (!kinguinOrderId) throw new Error("Kinguin order id manquant");

        await supabase.from("kinguin_orders").insert({
          order_item_id: item.id,
          kinguin_order_id: kinguinOrderId,
          status: created.status || "pending",
          amount_eur: Number(item.price) || null,
          raw: created,
        });

        await supabase.from("order_items").update({
          kinguin_order_id: kinguinOrderId,
          kinguin_status: created.status || "pending",
        }).eq("id", item.id);

        // 2. Poll order status until dispatched
        let finalStatus = created.status || "pending";
        for (let i = 0; i < 15; i++) {
          await sleep(2500);
          const check = await kgFetch(`/esa/api/v1/order/${encodeURIComponent(kinguinOrderId)}`);
          if (!check.ok) continue;
          finalStatus = check.body?.status || finalStatus;
          if (["dispatched", "delivered", "complete"].includes(finalStatus)) break;
          if (["failed", "cancelled", "canceled", "rejected"].includes(finalStatus)) break;
        }

        // 3. Fetch the keys if order dispatched
        let delivery: any = null;
        if (["dispatched", "delivered", "complete"].includes(finalStatus)) {
          const keysRes = await kgFetch(`/esa/api/v1/order/${encodeURIComponent(kinguinOrderId)}/keys`);
          if (keysRes.ok) {
            delivery = {
              keys: keysRes.body?.keys || keysRes.body?.serials || keysRes.body || [],
              platform: (item._kinguin_meta as any)?.platform || null,
              region: (item._kinguin_meta as any)?.region || null,
            };
            finalStatus = "delivered";
          }
        }

        await supabase.from("order_items").update({
          kinguin_status: finalStatus,
          kinguin_delivery: delivery,
        }).eq("id", item.id);

        await supabase.from("kinguin_orders").update({
          status: finalStatus,
          raw: { ...created, last_check: delivery },
        }).eq("kinguin_order_id", kinguinOrderId);

        if (delivery) {
          await postDeliveryMessage(item.product_name || "Produit Kinguin", delivery);
        } else {
          await postPendingMessage(item.product_name || "Produit Kinguin");
        }

        results.push({ item_id: item.id, status: finalStatus, delivered: !!delivery });
      } catch (e: any) {
        await supabase.from("order_items").update({ kinguin_status: "failed" }).eq("id", item.id);
        await postPendingMessage(item.product_name || "Produit Kinguin");
        results.push({ item_id: item.id, status: "failed", error: e.message });
      }
    }

    // Auto-promote order to "livree" once every Kinguin item is delivered
    // and there is no other item (Bitrefill or manual) still pending.
    try {
      const { data: freshItems } = await supabase
        .from("order_items")
        .select("id, kinguin_status, kinguin_order_id, kinguin_delivery, bitrefill_status, bitrefill_invoice_id, bitrefill_delivery, product_id")
        .eq("order_id", orderId);
      const allItems = freshItems || [];

      // Re-fetch products to know which are Kinguin / Bitrefill
      const ids = Array.from(new Set(allItems.map((it: any) => it.product_id).filter(Boolean)));
      let prodMap: Record<string, any> = productsById;
      if (ids.length > 0) {
        const { data: ps } = await supabase.from("products")
          .select("id, kinguin_product_id, bitrefill_product_id")
          .in("id", ids);
        for (const p of ps || []) prodMap[p.id] = { ...prodMap[p.id], ...p };
      }

      // A Kinguin item = product-level link OR variant-level link
      const variantLinkedProductIds = new Set(Object.keys(variantsByProduct));
      const isKinguinItem = (it: any) =>
        prodMap[it.product_id]?.kinguin_product_id || variantLinkedProductIds.has(it.product_id);
      const kinguinItems = allItems.filter(isKinguinItem);
      const bitrefillItems = allItems.filter((it: any) => prodMap[it.product_id]?.bitrefill_product_id);
      const otherItems = allItems.filter((it: any) =>
        !isKinguinItem(it) && !prodMap[it.product_id]?.bitrefill_product_id
      );

      const allKinguinDelivered = kinguinItems.length === 0 || kinguinItems.every((it: any) =>
        it.kinguin_delivery && (it.kinguin_status === "delivered" || it.kinguin_status === "complete")
      );
      const allBitrefillDelivered = bitrefillItems.length === 0 || bitrefillItems.every((it: any) =>
        it.bitrefill_delivery && (it.bitrefill_status === "complete" || it.bitrefill_status === "delivered")
      );

      if (allKinguinDelivered && allBitrefillDelivered && otherItems.length === 0 && (kinguinItems.length > 0 || bitrefillItems.length > 0)) {
        const { data: ord } = await supabase.from("orders").select("status").eq("id", orderId).maybeSingle();
        if (ord && (ord.status === "payee" || ord.status === "en_attente")) {
          await supabase.from("orders").update({ status: "livree" }).eq("id", orderId);
          console.log("[kinguin-fulfill] order", orderId, "→ livree");
        }
      }
    } catch (e) {
      console.error("[kinguin-fulfill] auto-promote error", e);
    }

    return json({ success: true, fulfilled: results.length, results });
  } catch (e) {
    console.error("[kinguin-fulfill] error:", e);
    return json({ error: (e as Error).message || "Erreur serveur" }, 500);
  }
});
