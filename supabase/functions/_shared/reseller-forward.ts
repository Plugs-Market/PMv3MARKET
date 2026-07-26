// Transmission d'une commande vers une boutique fournisseur (reseller).
// Utilisé par l'action manuelle admin (`admin-reseller/forward_order`) ET par
// l'automatisation déclenchée dès que la commande passe en statut "payée".

import { decryptAES } from "./aes.ts";
import { resellerFetch, safeFetch } from "./reseller-guard.ts";

type Supa = any;

export type ForwardResult = {
  ok: boolean;
  status?: "sent" | "failed" | "already_sent";
  error?: string;
  items_sent?: number;
  shipping_fields_sent?: number;
};

export async function forwardOrderToSource(
  supabase: Supa,
  opts: { orderId: string; sourceId: string; sentBy?: string | null },
): Promise<ForwardResult> {
  const { orderId, sourceId } = opts;
  if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^[0-9a-f-]{36}$/i.test(sourceId)) {
    return { ok: false, error: "Paramètres invalides" };
  }

  // Un envoi réussi suffit : on n'autorise pas de renvoi de la commande.
  const { data: alreadySent } = await supabase
    .from("reseller_order_forwards")
    .select("id, status, callback_secret")
    .eq("order_id", orderId)
    .eq("source_id", sourceId)
    .maybeSingle();
  if (alreadySent && alreadySent.status === "sent") {
    return { ok: false, status: "already_sent", error: "Cette commande a déjà été transmise à ce revendeur" };
  }

  const { data: source } = await supabase
    .from("reseller_sources")
    .select("id, label, base_url, api_key_encrypted, is_active, default_markup_percent")
    .eq("id", sourceId)
    .maybeSingle();
  if (!source) return { ok: false, error: "Fournisseur introuvable" };
  if (source.is_active === false) return { ok: false, error: "Fournisseur désactivé" };

  const { data: orderItems } = await supabase
    .from("order_items")
    .select(
      "product_id, product_name, variant_label, price, quantity, reseller_source_id, reseller_source_label, reseller_unit_cost_eur, reseller_markup_percent, reseller_supplier_name",
    )
    .eq("order_id", orderId);
  if (!orderItems || orderItems.length === 0) return { ok: false, error: "Commande vide" };

  const { data: prods } = await supabase
    .from("products")
    .select("id, reseller_source_id, reseller_meta")
    .in("id", orderItems.map((i: any) => i.product_id).filter(Boolean));

  const infoById = new Map<string, any>();
  for (const p of prods || []) {
    const meta = (p.reseller_meta || {}) as any;
    const matches =
      p.reseller_source_id === sourceId ||
      (!p.reseller_source_id &&
        String(meta.supplier_label || "").toLowerCase() === String(source.label || "").toLowerCase());
    if (!matches) continue;
    infoById.set(p.id, {
      markup: Number(meta.markup_percent) || Number(source.default_markup_percent) || 0,
      reseller_price: meta.reseller_price != null ? Number(meta.reseller_price) : null,
      supplier_name: meta.supplier_name || null,
    });
  }

  const items: any[] = [];
  let amount = 0;
  for (const it of orderItems) {
    const snapshotMatches =
      it.reseller_source_id === sourceId ||
      (!it.reseller_source_id &&
        !!it.reseller_source_label &&
        String(it.reseller_source_label).toLowerCase() === String(source.label || "").toLowerCase());
    const info = snapshotMatches
      ? {
          markup:
            it.reseller_markup_percent != null
              ? Number(it.reseller_markup_percent)
              : Number(source.default_markup_percent) || 0,
          reseller_price: it.reseller_unit_cost_eur != null ? Number(it.reseller_unit_cost_eur) : null,
          supplier_name: it.reseller_supplier_name || null,
        }
      : infoById.get(it.product_id);
    if (!info) continue;
    const qty = Number(it.quantity || 1);
    const unitCost =
      info.reseller_price != null && info.reseller_price > 0
        ? info.reseller_price
        : Number(it.price) / (1 + info.markup / 100);
    amount += unitCost * qty;
    items.push({
      product_name: info.supplier_name || it.product_name,
      variant_label: it.variant_label,
      quantity: qty,
      price: Math.round(unitCost * 100) / 100,
    });
  }
  if (items.length === 0) return { ok: false, error: "Aucun produit de ce fournisseur dans la commande" };

  const { data: shipRows } = await supabase
    .from("order_shipping_fields")
    .select("field_label, encrypted_value")
    .eq("order_id", orderId);
  const shipping_info: { label: string; value: string }[] = [];
  for (const r of shipRows || []) {
    try {
      const value = await decryptAES(r.encrypted_value);
      if (value) shipping_info.push({ label: r.field_label || "Champ", value });
    } catch { /* ignore */ }
  }

  const { data: settings } = await supabase
    .from("site_settings")
    .select("site_title")
    .limit(1)
    .maybeSingle();

  const callbackSecret =
    (alreadySent?.callback_secret as string | null) ||
    Array.from(crypto.getRandomValues(new Uint8Array(24)))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  // URL de rappel transmise au fournisseur. Si le proxy de marque est installé
  // sur le domaine (secret PUBLIC_API_BASE, ex "https://plugs-market.fr"),
  // on expose l'URL de marque plutôt que l'URL technique du backend.
  const publicApiBase = (Deno.env.get("PUBLIC_API_BASE") || "").trim().replace(/\/+$/, "");
  const callbackUrl = /^https:\/\/[^\s/]+$/i.test(publicApiBase)
    ? `${publicApiBase}/api/reseller/tracking-callback`
    : `${Deno.env.get("SUPABASE_URL")}/functions/v1/reseller-tracking-callback`;

  let status: "sent" | "failed" = "sent";
  let errMsg: string | null = null;
  try {
    const apiKey = await decryptAES(source.api_key_encrypted);
    const res = await resellerFetch(String(source.base_url), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
      body: JSON.stringify({
        action: "notify_sale",
        remote_order_ref: orderId,
        buyer_shop: settings?.site_title || null,
        amount_eur: Math.round(amount * 100) / 100,
        items,
        shipping_info,
        callback_url: callbackUrl,
        callback_secret: callbackSecret,
        status: "pending",
        fulfillment_status: "à préparer",
      }),
    });
    const text = await res.text();
    if (!res.ok) {
      let parsed: any = {};
      try { parsed = JSON.parse(text); } catch { /* ignore */ }
      throw new Error(parsed?.error || `HTTP ${res.status}`);
    }
  } catch (e: any) {
    status = "failed";
    errMsg = String(e?.message || "Envoi impossible").slice(0, 400);
  }

  const forwardRow: Record<string, unknown> = {
    order_id: orderId,
    source_id: sourceId,
    source_label: source.label,
    items,
    shipping_included: shipping_info.length > 0,
    amount_eur: Math.round(amount * 100) / 100,
    status,
    error: errMsg,
    callback_secret: callbackSecret,
    sent_by: opts.sentBy ?? null,
    sent_at: new Date().toISOString(),
  };

  if (alreadySent?.id) {
    await supabase.from("reseller_order_forwards").update(forwardRow).eq("id", alreadySent.id);
  } else {
    await supabase.from("reseller_order_forwards").insert(forwardRow);
  }

  if (status === "failed") return { ok: false, status, error: errMsg || "Envoi impossible" };
  return {
    ok: true,
    status,
    items_sent: items.length,
    shipping_fields_sent: shipping_info.length,
  };
}

// Transmission automatique de tous les fournisseurs concernés par une commande
// dès qu'elle est payée. Best-effort : n'interrompt jamais le flux de paiement.
export async function autoForwardPaidOrder(supabase: Supa, orderId: string): Promise<void> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(orderId || "")) return;

    const { data: order } = await supabase
      .from("orders")
      .select("id, status")
      .eq("id", orderId)
      .maybeSingle();
    if (!order || !["payee", "livree"].includes(String(order.status))) return;

    const { data: items } = await supabase
      .from("order_items")
      .select("product_id, reseller_source_id, reseller_source_label")
      .eq("order_id", orderId);
    if (!items || items.length === 0) return;

    const sourceIds = new Set<string>();
    for (const it of items) {
      if (it.reseller_source_id) sourceIds.add(it.reseller_source_id as string);
    }

    // Fallback : produits encore présents en base sans snapshot de fournisseur.
    const missing = items.filter((i: any) => !i.reseller_source_id && i.product_id).map((i: any) => i.product_id);
    if (missing.length > 0) {
      const { data: prods } = await supabase
        .from("products")
        .select("id, reseller_source_id")
        .in("id", missing);
      for (const p of prods || []) {
        if (p.reseller_source_id) sourceIds.add(p.reseller_source_id as string);
      }
    }
    if (sourceIds.size === 0) return;

    const { data: sent } = await supabase
      .from("reseller_order_forwards")
      .select("source_id, status")
      .eq("order_id", orderId);
    const alreadySent = new Set(
      (sent || []).filter((r: any) => r.status === "sent").map((r: any) => r.source_id),
    );

    for (const sourceId of sourceIds) {
      if (alreadySent.has(sourceId)) continue;
      try {
        await forwardOrderToSource(supabase, { orderId, sourceId, sentBy: null });
      } catch (_e) { /* best-effort */ }
    }
  } catch (_e) { /* best-effort */ }
}

/**
 * Informe les fournisseurs revendeurs de l'état final d'une commande
 * (livrée / annulée) pour qu'ils verrouillent la modification du suivi.
 * Best-effort : n'interrompt jamais le flux appelant.
 */
export async function notifySuppliersOrderStatus(
  supabase: Supa,
  orderId: string,
  fulfillmentStatus: string,
): Promise<void> {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(orderId || "")) return;
    const { data: forwards } = await supabase
      .from("reseller_order_forwards")
      .select("source_id, status")
      .eq("order_id", orderId);
    const sourceIds = (forwards || [])
      .filter((f: any) => f.status === "sent")
      .map((f: any) => f.source_id);
    if (sourceIds.length === 0) return;

    const { data: sources } = await supabase
      .from("reseller_sources")
      .select("id, base_url, api_key_encrypted")
      .in("id", sourceIds);

    for (const src of sources || []) {
      try {
        const apiKey = await decryptAES(src.api_key_encrypted);
        await resellerFetch(String(src.base_url), {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
          body: JSON.stringify({
            action: "order_update",
            remote_order_ref: orderId,
            fulfillment_status: fulfillmentStatus,
          }),
        });
      } catch (_e) { /* best-effort */ }
    }
  } catch (_e) { /* best-effort */ }
}
