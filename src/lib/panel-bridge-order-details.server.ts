/**
 * Kit d'intégration 4.57.0 — enrichissement des détails de commande exposés
 * au panel admin distant via le pont de pilotage.
 *
 * Ajoute, sans rien retirer de l'existant :
 *  - contact_fields  : coordonnées saisies dans les formulaires MEET-UP / LIVRAISON
 *  - delivered_keys  : clés réellement délivrées (Keys Storage), rattachées à l'article
 *  - items normalisés: id, name, variant, quantity, price, provider, status
 *
 * `shipping_fields` (commandes ENVOIE POSTAL) reste strictement inchangé.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptAES } from "@/lib/crypto/aes.server";

const db = () => supabaseAdmin as any;

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

async function maybeDecrypt(value: unknown): Promise<string> {
  const raw = str(value);
  if (!raw) return "";
  if (!raw.includes(":")) return raw;
  try {
    return await decryptAES(raw);
  } catch {
    return raw;
  }
}

export interface NormalizedItem {
  id: string;
  name: string;
  variant: string;
  /** 4.91.2 — nom de la variante achetée, sans le nom du produit. */
  variant_label: string;
  /** 4.91.2 — nom de la déclinaison (groupe de variantes), ex. « Poids ». */
  variant_group_name: string;
  product_name: string;
  category_name: string;
  product_type: string;
  quantity: number;
  price: number;
  provider: string;
  status: string;
}

export interface OrderExtras {
  items: NormalizedItem[];
  /** 4.91.2 — toutes les réponses du formulaire de livraison, normalisées. */
  shipping_fields: { label: string; value: string }[];
  contact_fields: { label: string; value: string }[];
  meetup_fields: { label: string; value: string }[];
  contact_info: { label: string; value: string }[];
  delivered_keys: { item_id: string; item_name: string; variant: string; values: string[] }[];
}

const MEETUP_TYPES = new Set(["MEET-UP", "LIVRAISON"]);

function typeIsMeetup(productType: unknown): boolean {
  return str(productType)
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .some((t) => MEETUP_TYPES.has(t));
}

/** Libellés déclarés dans les formulaires de contact MEET-UP / LIVRAISON. */
async function meetupFormLabels(): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    const { data } = await db().from("meetup_order_forms").select("form_fields");
    for (const row of (data || []) as any[]) {
      const fields = Array.isArray(row?.form_fields) ? row.form_fields : [];
      for (const f of fields) {
        const label = str(f?.label).trim();
        if (label) out.add(label.toLowerCase());
      }
    }
  } catch {
    /* non bloquant */
  }
  return out;
}

/**
 * Calcule les extras (items normalisés, contact_fields, delivered_keys) pour
 * un lot de commandes. Toujours non bloquant : en cas d'erreur, renvoie {}.
 */
export async function buildOrderExtras(orderIds: string[]): Promise<Record<string, OrderExtras>> {
  const ids = [...new Set(orderIds.filter(Boolean))];
  const out: Record<string, OrderExtras> = {};
  if (ids.length === 0) return out;

  try {
    const [{ data: orders }, { data: rawItems }, { data: fieldRows }] = await Promise.all([
      db().from("orders").select("id, status, payment_method").in("id", ids),
      db()
        .from("order_items")
        .select(
          "id, order_id, product_id, product_name, variant_label, quantity, price, bitrefill_status, kinguin_status",
        )
        .in("order_id", ids),
      db().from("order_shipping_fields").select("order_id, field_label, encrypted_value").in("order_id", ids),
    ]);

    const items = (rawItems || []) as any[];
    const productIds = [...new Set(items.map((i) => i.product_id).filter(Boolean))];

    let productMap: Record<string, any> = {};
    if (productIds.length > 0) {
      const { data: products } = await db()
        .from("products")
        .select("id, product_type, bitrefill_product_id, kinguin_product_id")
        .in("id", productIds);
      for (const p of (products || []) as any[]) productMap[p.id] = p;
    }

    // 4.91.2 — déclinaisons : `order_items` ne stocke que `variant_label`
    // (parfois « Déclinaison — Variante »). On retrouve la variante du produit
    // puis le nom de son groupe (la déclinaison).
    const variantsByProduct: Record<string, { label: string; group_id: string | null }[]> = {};
    const groupMap: Record<string, string> = {};
    if (productIds.length > 0) {
      try {
        const { data: variants } = await db()
          .from("product_variants")
          .select("id, label, group_id, product_id")
          .in("product_id", productIds);
        for (const v of (variants || []) as any[]) {
          (variantsByProduct[v.product_id] ||= []).push({ label: str(v.label), group_id: v.group_id ?? null });
        }
        const groupIds = [
          ...new Set(
            Object.values(variantsByProduct)
              .flat()
              .map((v) => v.group_id)
              .filter(Boolean),
          ),
        ] as string[];
        if (groupIds.length > 0) {
          const { data: groups } = await db().from("product_variant_groups").select("id, name").in("id", groupIds);
          for (const g of (groups || []) as any[]) groupMap[g.id] = str(g.name);
        }
      } catch {
        /* non bloquant */
      }
    }

    const SEP = /\s+[—–-]\s+/;
    /** Retrouve { variant_label, variant_group_name } depuis le libellé stocké. */
    const resolveVariant = (productId: string, stored: string) => {
      const raw = stored.trim();
      if (!raw) return { variant_label: "", variant_group_name: "" };
      const list = variantsByProduct[productId] || [];
      const parts = raw.split(SEP);
      const tail = parts[parts.length - 1]?.trim() ?? raw;
      const head = parts.length > 1 ? parts.slice(0, -1).join(" — ").trim() : "";
      const match =
        list.find((v) => v.label.trim() === raw) ||
        list.find((v) => v.label.trim() === tail) ||
        list.find((v) => v.label.trim().toLowerCase() === tail.toLowerCase());
      if (match) {
        return {
          variant_label: match.label,
          variant_group_name: match.group_id ? str(groupMap[match.group_id]) || head : head,
        };
      }
      return { variant_label: tail, variant_group_name: head };
    };


    // Clés délivrées (Keys Storage) par ligne de commande.
    let keysByItem: Record<string, string[]> = {};
    try {
      const { storedKeysForOrders } = await import("@/lib/keys/keys-admin.server");
      keysByItem = await storedKeysForOrders(ids);
    } catch {
      /* non bloquant */
    }

    const labels = await meetupFormLabels();
    const orderById: Record<string, any> = {};
    for (const o of (orders || []) as any[]) orderById[o.id] = o;

    // Initialisation
    for (const id of ids) {
      out[id] = {
        items: [],
        shipping_fields: [],
        contact_fields: [],
        meetup_fields: [],
        contact_info: [],
        delivered_keys: [],
      };
    }

    const meetupOrder: Record<string, boolean> = {};
    for (const it of items) {
      const bucket = out[it.order_id];
      if (!bucket) continue;
      const product = productMap[it.product_id] || {};
      const name = await maybeDecrypt(it.product_name);
      const variant = await maybeDecrypt(it.variant_label);
      const provider = product.bitrefill_product_id
        ? "bitrefill"
        : product.kinguin_product_id
          ? "kinguin"
          : (keysByItem[it.id] || []).length > 0
            ? "keys"
            : "manual";
      const status = str(it.bitrefill_status || it.kinguin_status || orderById[it.order_id]?.status || "");
      const vRef = it.variant_id ? variantMap[str(it.variant_id)] : undefined;
      const variantLabel = str(vRef?.label) || variant;
      const groupName = vRef?.group_id ? str(groupMap[vRef.group_id]) : "";
      bucket.items.push({
        id: str(it.id),
        name,
        variant,
        variant_label: variantLabel,
        variant_group_name: groupName,
        product_name: name,
        category_name: "",
        product_type: str(it.selected_product_type || product.product_type || ""),
        quantity: Number(it.quantity) || 0,
        price: Number(it.price) || 0,
        provider,
        status,
      });

      const values = keysByItem[it.id] || [];
      if (values.length > 0) {
        bucket.delivered_keys.push({ item_id: str(it.id), item_name: name, variant, values });
      }

      const selected = str(it.selected_product_type).trim().toUpperCase();
      if (MEETUP_TYPES.has(selected) || (!selected && typeIsMeetup(product.product_type))) {
        meetupOrder[it.order_id] = true;
      }
    }

    for (const row of (fieldRows || []) as any[]) {
      const bucket = out[row.order_id];
      if (!bucket) continue;
      const label = str(row.field_label);
      const value = await maybeDecrypt(row.encrypted_value);
      // 4.91.2 — toutes les réponses du formulaire, normalisées {label, value}.
      bucket.shipping_fields.push({ label, value });
      const isMeetupOrder = meetupOrder[row.order_id] || orderById[row.order_id]?.payment_method === "meetup";
      // Un champ est "contact" s'il provient d'un formulaire MEET-UP / LIVRAISON,
      // ou si la commande entière est de type meetup.
      if (!isMeetupOrder && !labels.has(label.trim().toLowerCase())) continue;
      bucket.contact_fields.push({ label, value });
    }

    for (const id of ids) {
      const b = out[id];
      if (!b) continue;
      b.meetup_fields = b.contact_fields;
      b.contact_info = b.contact_fields;
    }
  } catch {
    /* non bloquant : on renvoie ce qui a pu être calculé */
  }

  return out;
}

/** Enrichit la réponse de `getOrderDetails` (une seule commande). */
export async function withOrderDetailExtras(result: any, orderId: string): Promise<any> {
  if (!result || result.success === false || !result.order) return result;
  const extras = (await buildOrderExtras([orderId]))[orderId];
  if (!extras) return result;
  return {
    ...result,
    order: {
      ...result.order,
      items: extras.items.length > 0 ? extras.items : result.order.items,
      raw_items: result.order.items,
      shipping_fields: extras.shipping_fields,
      contact_fields: extras.contact_fields,
      meetup_fields: extras.meetup_fields,
      contact_info: extras.contact_info,
      delivered_keys: extras.delivered_keys,
    },
    shipping_fields: extras.shipping_fields,
    contact_fields: extras.contact_fields,
    meetup_fields: extras.meetup_fields,
    contact_info: extras.contact_info,
    delivered_keys: extras.delivered_keys,
  };
}

/** Enrichit la réponse de `list_orders`. */
export async function withOrdersListExtras(result: any): Promise<any> {
  if (!result || !Array.isArray(result.orders) || result.orders.length === 0) return result;
  const ids = result.orders.map((o: any) => str(o?.id)).filter(Boolean);
  const extras = await buildOrderExtras(ids);
  return {
    ...result,
    orders: result.orders.map((o: any) => {
      const e = extras[str(o?.id)];
      if (!e) return o;
      return {
        ...o,
        items: e.items.length > 0 ? e.items : o.items,
        raw_items: o.items,
        shipping_fields: e.shipping_fields,
        contact_fields: e.contact_fields,
        meetup_fields: e.meetup_fields,
        contact_info: e.contact_info,
        delivered_keys: e.delivered_keys,
      };
    }),
  };
}
