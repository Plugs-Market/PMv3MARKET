import { supabaseAdmin } from "@/integrations/supabase/client.server";

const encoder = new TextEncoder();
let hmacKey: CryptoKey | null = null;
let aesKey: CryptoKey | null = null;

function getSecret() {
  const secret = process.env["AES_ENCRYPTION_KEY"];
  if (!secret) throw new Error("Configuration backend incomplète");
  return secret;
}

async function getHmacKey() {
  if (hmacKey) return hmacKey;
  hmacKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(getSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hmacKey;
}

async function hashSessionToken(token: string) {
  const key = await getHmacKey();
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(token));
  return Array.from(new Uint8Array(signature), (value) => value.toString(16).padStart(2, "0")).join("");
}

async function legacySessionTokenHash(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

async function getAesKey() {
  if (aesKey) return aesKey;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(getSecret()));
  aesKey = await crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["decrypt"]);
  return aesKey;
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function decryptCategoryName(value: unknown) {
  if (typeof value !== "string" || !value.includes(":")) return String(value ?? "");
  const [iv, ciphertext] = value.split(":");
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(iv) },
      await getAesKey(),
      base64ToBytes(ciphertext),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    return "Catégorie";
  }
}

async function requireAdmin(sessionToken: string | null): Promise<string> {
  const { isBridgeActor, bridgeAdminId } = await import("@/lib/server/bridge-actor.server");
  if (isBridgeActor(sessionToken)) return (await bridgeAdminId()) ?? "bridge";
  if (!sessionToken) throw new Error("Session admin invalide ou expirée");
  const db = supabaseAdmin as any;
  const hashes = await Promise.all([hashSessionToken(sessionToken), legacySessionTokenHash(sessionToken)]);
  const { data: session, error: sessionError } = await db
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", hashes)
    .maybeSingle();
  if (sessionError || !session || new Date(session.expires_at) < new Date()) {
    throw new Error("Session admin invalide ou expirée");
  }
  const { data: user } = await db.from("app_users").select("id, grade").eq("id", session.user_id).maybeSingle();
  if (!user || user.grade !== "Admin") throw new Error("Accès refusé");
  return String(user.id);
}


function siteBaseUrl() {
  const raw = (process.env["NAME_DOMAINE"] || "v2.plugs-market.fr")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  return `https://${raw}`;
}

async function archivedRefs(scope: "sale" | "purchase") {
  const { data, error } = await (supabaseAdmin as any)
    .from("reseller_archives")
    .select("ref")
    .eq("scope", scope)
    .limit(5000);
  if (error) throw new Error("Archivage reseller indisponible");
  return new Set<string>((data || []).map((row: any) => String(row.ref)));
}

export async function listAdminResellerKeys(sessionToken: string | null) {
  await requireAdmin(sessionToken);
  const db = supabaseAdmin as any;
  const [keysResult, categoriesResult] = await Promise.all([
    db
      .from("reseller_api_keys")
      .select("id, label, key_prefix, is_active, discount_percent, allowed_category_ids, allowed_ips, last_used_at, notes, created_at")
      .order("created_at", { ascending: false }),
    db.from("categories").select("id, name, sort_order").order("sort_order"),
  ]);
  if (keysResult.error || categoriesResult.error) throw new Error("Impossible de charger la configuration reseller");
  const categories = await Promise.all(
    (categoriesResult.data || []).map(async (category: any) => ({
      id: category.id,
      name: await decryptCategoryName(category.name),
    })),
  );
  return { success: true, keys: keysResult.data || [], categories, api_base: siteBaseUrl() };
}

export async function setAdminResellerArchive(
  sessionToken: string | null,
  scope: "sale" | "purchase",
  ref: string,
  archived: boolean,
) {
  await requireAdmin(sessionToken);
  const db = supabaseAdmin as any;
  if (archived) {
    const { error } = await db.from("reseller_archives").upsert({ scope, ref }, { onConflict: "scope,ref" });
    if (error) throw new Error("Impossible d’archiver cet élément");
  } else {
    const { error } = await db.from("reseller_archives").delete().eq("scope", scope).eq("ref", ref);
    if (error) throw new Error("Impossible de restaurer cet élément");
  }
  return { success: true };
}

export async function listAdminResellerSales(sessionToken: string | null, archived: boolean) {
  await requireAdmin(sessionToken);
  const db = supabaseAdmin as any;
  const [salesResult, refs] = await Promise.all([
    db.from("reseller_sales").select("*").order("created_at", { ascending: false }).limit(500),
    archivedRefs("sale"),
  ]);
  if (salesResult.error) throw new Error("Impossible de charger les ventes reseller");
  const all = salesResult.data || [];
  const sales = all.filter((row: any) => refs.has(String(row.id)) === archived);
  const total = all.reduce((sum: number, row: any) => sum + (Number(row.amount_eur) || 0), 0);
  return {
    success: true,
    sales,
    total_eur: Math.round(total * 100) / 100,
    archived_count: all.filter((row: any) => refs.has(String(row.id))).length,
    total_count: all.length,
  };
}

export async function listAdminResellerPurchases(sessionToken: string | null, archived: boolean) {
  await requireAdmin(sessionToken);
  const db = supabaseAdmin as any;
  const [{ data: products, error: productsError }, { data: sources, error: sourcesError }] = await Promise.all([
    db.from("products").select("id, reseller_source_id, reseller_meta"),
    db.from("reseller_sources").select("id, label, default_markup_percent"),
  ]);
  if (productsError || sourcesError) throw new Error("Impossible de charger les produits reseller");

  const sourceById = new Map<string, any>((sources || []).map((source: any) => [source.id, source]));
  const sourceByLabel = new Map<string, any>((sources || []).map((source: any) => [String(source.label || "").toLowerCase(), source]));
  const productInfo = new Map<string, any>();
  for (const product of products || []) {
    const meta = (product.reseller_meta || {}) as any;
    const source =
      (product.reseller_source_id && sourceById.get(product.reseller_source_id)) ||
      (meta.supplier_label && sourceByLabel.get(String(meta.supplier_label).toLowerCase())) ||
      null;
    if (!source && !meta.supplier_label && !meta.reseller_price) continue;
    productInfo.set(product.id, {
      source_id: source?.id || null,
      source_label: source?.label || meta.supplier_label || "Fournisseur",
      markup: Number(meta.markup_percent) || Number(source?.default_markup_percent) || 0,
      reseller_price: meta.reseller_price != null ? Number(meta.reseller_price) : null,
      supplier_name: meta.supplier_name || null,
    });
  }

  const itemColumns = "id, order_id, product_id, product_name, variant_label, price, quantity, reseller_source_id, reseller_source_label, reseller_unit_cost_eur, reseller_markup_percent, reseller_supplier_name";
  const [snapshotItems, productItems, payoutsResult, forwardsResult] = await Promise.all([
    db.from("order_items").select(itemColumns).not("reseller_source_label", "is", null).limit(2000),
    productInfo.size > 0 ? db.from("order_items").select(itemColumns).in("product_id", [...productInfo.keys()]).limit(2000) : Promise.resolve({ data: [], error: null }),
    db.from("reseller_payouts").select("order_id, source_id, source_label, amount_eur, status, currency, txid, created_at, items").order("created_at", { ascending: false }).limit(1000),
    db.from("reseller_order_forwards").select("order_id, source_id, source_label, status, sent_at, error, shipping_included, tracking_number, tracking_message, tracking_received_at, ticket_sent_at").limit(1000),
  ]);
  if (snapshotItems.error || productItems.error || payoutsResult.error || forwardsResult.error) throw new Error("Impossible de charger les achats reseller");

  const itemsById = new Map<string, any>();
  for (const item of [...(snapshotItems.data || []), ...(productItems.data || [])]) itemsById.set(item.id, item);
  const items = [...itemsById.values()];
  const payouts = payoutsResult.data || [];
  const forwards = forwardsResult.data || [];
  const orderIds = [...new Set([
    ...items.map((item: any) => item.order_id),
    ...payouts.map((payout: any) => payout.order_id),
    ...forwards.map((forward: any) => forward.order_id),
  ].filter(Boolean))];
  if (orderIds.length === 0) return { success: true, purchases: [], total_cost_eur: 0, total_sale_eur: 0, archived_count: 0, total_count: 0 };

  const [{ data: orders, error: ordersError }, { data: tickets, error: ticketsError }] = await Promise.all([
    db.from("orders").select("id, total, status, created_at, payment_method, user_id").in("id", orderIds),
    db.from("support_tickets").select("order_id, status, created_at").in("order_id", orderIds).order("created_at", { ascending: false }),
  ]);
  if (ordersError || ticketsError) throw new Error("Impossible de charger les commandes reseller");
  const userIds = [...new Set((orders || []).map((order: any) => order.user_id).filter(Boolean))];
  const { data: users } = userIds.length ? await db.from("app_users").select("id, username").in("id", userIds) : { data: [] };
  const usersById = new Map<string, string>((users || []).map((user: any) => [user.id, user.username]));
  const ordersById = new Map<string, any>((orders || []).map((order: any) => [order.id, { ...order, username: usersById.get(order.user_id) || null }]));
  const ticketStatuses = new Map<string, string>();
  for (const ticket of tickets || []) if (ticket.order_id && !ticketStatuses.has(ticket.order_id)) ticketStatuses.set(ticket.order_id, ticket.status);

  const key = (orderId: string, sourceId: string | null) => `${orderId}::${sourceId || ""}`;
  const labelKey = (orderId: string, label: string | null) => `${orderId}::label:${String(label || "").toLowerCase()}`;
  const payoutByKey = new Map<string, any>();
  for (const payout of payouts) payoutByKey.set(payout.source_id ? key(payout.order_id, payout.source_id) : labelKey(payout.order_id, payout.source_label), payout);
  const forwardByKey = new Map<string, any>();
  for (const forward of forwards) forwardByKey.set(forward.source_id ? key(forward.order_id, forward.source_id) : labelKey(forward.order_id, forward.source_label), forward);
  const groups = new Map<string, any>();
  const makeGroup = (groupKey: string, orderId: string, sourceId: string | null, sourceLabel: string) => {
    const existing = groups.get(groupKey);
    if (existing) return existing;
    const order = ordersById.get(orderId) || null;
    const payout = payoutByKey.get(groupKey) || null;
    const forward = forwardByKey.get(groupKey) || null;
    const group = {
      id: groupKey,
      order_id: orderId,
      source_id: sourceId,
      source_label: payout?.source_label || forward?.source_label || sourceLabel,
      amount_eur: 0,
      sale_eur: 0,
      status: payout?.status || "non payé",
      currency: payout?.currency || null,
      txid: payout?.txid || null,
      created_at: order?.created_at || payout?.created_at || forward?.sent_at || null,
      forward_status: forward?.status || null,
      forwarded_at: forward?.sent_at || null,
      forward_error: forward?.error || null,
      tracking_number: forward?.tracking_number || null,
      tracking_message: forward?.tracking_message || null,
      tracking_received_at: forward?.tracking_received_at || null,
      ticket_sent_at: forward?.ticket_sent_at || null,
      ticket_status: ticketStatuses.get(orderId) || null,
      order,
      items: [],
    };
    groups.set(groupKey, group);
    return group;
  };

  for (const item of items) {
    const fallback = productInfo.get(item.product_id);
    const sourceId = item.reseller_source_id || fallback?.source_id || null;
    const sourceLabel = item.reseller_source_label || fallback?.source_label || "Fournisseur";
    const markup = item.reseller_markup_percent != null ? Number(item.reseller_markup_percent) : Number(fallback?.markup) || 0;
    const resellerPrice = item.reseller_unit_cost_eur != null ? Number(item.reseller_unit_cost_eur) : fallback?.reseller_price ?? null;
    const group = makeGroup(sourceId ? key(item.order_id, sourceId) : labelKey(item.order_id, sourceLabel), item.order_id, sourceId, sourceLabel);
    const quantity = Number(item.quantity || 1);
    const line = Number(item.price) * quantity;
    const unitCost = resellerPrice != null && resellerPrice > 0 ? resellerPrice : Number(item.price) / (1 + markup / 100);
    group.amount_eur += unitCost * quantity;
    group.sale_eur += line;
    group.items.push({ product_name: item.reseller_supplier_name || fallback?.supplier_name || item.product_name, variant_label: item.variant_label, quantity: item.quantity, price: item.price });
  }
  for (const payout of payouts) {
    const groupKey = payout.source_id ? key(payout.order_id, payout.source_id) : labelKey(payout.order_id, payout.source_label);
    if (groups.has(groupKey)) continue;
    const group = makeGroup(groupKey, payout.order_id, payout.source_id || null, payout.source_label || "Fournisseur");
    group.amount_eur = Number(payout.amount_eur) || 0;
    for (const item of Array.isArray(payout.items) ? payout.items : []) {
      const quantity = Number(item.quantity || 1);
      const price = Number(item.sale_price ?? item.unit_cost_eur ?? 0);
      group.sale_eur += price * quantity;
      group.items.push({ product_name: item.product_name || "Produit supprimé", variant_label: item.variant_label || null, quantity, price });
    }
  }
  for (const forward of forwards) {
    const groupKey = forward.source_id ? key(forward.order_id, forward.source_id) : labelKey(forward.order_id, forward.source_label);
    if (!groups.has(groupKey)) makeGroup(groupKey, forward.order_id, forward.source_id || null, forward.source_label || "Fournisseur");
  }

  const refs = await archivedRefs("purchase");
  const allGroups = [...groups.values()].map((group: any) => ({ ...group, amount_eur: Math.round(group.amount_eur * 100) / 100, sale_eur: Math.round(group.sale_eur * 100) / 100 }));
  const purchases = allGroups
    .filter((group: any) => refs.has(String(group.id)) === archived)
    .sort((a: any, b: any) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, 300);
  const totalCost = allGroups.reduce((sum: number, row: any) => sum + (Number(row.amount_eur) || 0), 0);
  const totalSale = allGroups.reduce((sum: number, row: any) => sum + (Number(row.sale_eur) || 0), 0);
  return {
    success: true,
    purchases,
    total_cost_eur: Math.round(totalCost * 100) / 100,
    total_sale_eur: Math.round(totalSale * 100) / 100,
    archived_count: allGroups.filter((group: any) => refs.has(String(group.id))).length,
    total_count: allGroups.length,
  };
}

export async function listAdminResellerTransactions(sessionToken: string | null) {
  await requireAdmin(sessionToken);
  const db = supabaseAdmin as any;
  const [salesResult, payoutsResult] = await Promise.all([
    db.from("reseller_sales").select("id, api_key_label, buyer_shop, amount_eur, currency, crypto_amount, destination_address, txid, status, remote_order_ref, created_at").order("created_at", { ascending: false }).limit(300),
    db.from("reseller_payouts").select("id, source_id, source_label, order_id, amount_eur, currency, crypto_amount, destination_address, txid, status, fee_eur, error, attempts, items, created_at, sent_at").order("created_at", { ascending: false }).limit(300),
  ]);
  if (salesResult.error || payoutsResult.error) throw new Error("Impossible de charger les transactions reseller");
  const incoming = (salesResult.data || []).map((row: any) => ({ id: row.id, direction: "in", counterparty: row.buyer_shop || row.api_key_label || "Revendeur", amount_eur: Number(row.amount_eur) || 0, currency: row.currency, crypto_amount: row.crypto_amount, address: row.destination_address, txid: row.txid, status: row.status, fee_eur: null, order_ref: row.remote_order_ref, at: row.created_at }));
  const outgoing = (payoutsResult.data || []).map((row: any) => ({ id: row.id, direction: "out", counterparty: row.source_label || "Fournisseur", amount_eur: Number(row.amount_eur) || 0, currency: row.currency, crypto_amount: row.crypto_amount, address: row.destination_address, txid: row.txid, status: row.status, fee_eur: row.fee_eur, error: row.error, attempts: row.attempts, items: row.items || [], order_id: row.order_id, source_id: row.source_id, order_ref: row.order_id, created_at: row.created_at, sent_at: row.sent_at, at: row.sent_at || row.created_at }));
  const transactions = [...incoming, ...outgoing].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    success: true,
    transactions,
    total_in_eur: round(incoming.filter((row: any) => row.status === "received" || row.status === "sent").reduce((sum: number, row: any) => sum + row.amount_eur, 0)),
    total_out_eur: round(outgoing.filter((row: any) => row.status === "sent").reduce((sum: number, row: any) => sum + row.amount_eur, 0)),
  };
}

/* ---------------------------------------------------------- Clés API ----- */

const UUID_RE = /^[0-9a-f-]{36}$/i;

async function sha256Hex(input: string) {
  const buf = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function generateKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `rsk_live_${out}`;
}

const clampPercent = (value: unknown) => Math.max(0, Math.min(95, Number(value) || 0));

const sanitizeUuidArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((x) => typeof x === "string" && UUID_RE.test(x)).slice(0, 200) : [];

const sanitizeIps = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .filter((x) => typeof x === "string" && /^[0-9a-fA-F.:]{3,45}$/.test(x.trim()))
        .map((x) => String(x).trim())
        .slice(0, 50)
    : [];

export async function createAdminResellerKey(sessionToken: string | null, input: Record<string, unknown>) {
  const adminId = await requireAdmin(sessionToken);
  const label = String(input.label || "").trim().slice(0, 80);
  if (!label) throw new Error("Nom de la clé requis");
  const raw = generateKey();
  const { data, error } = await (supabaseAdmin as any)
    .from("reseller_api_keys")
    .insert({
      label,
      key_hash: await sha256Hex(raw),
      key_prefix: raw.slice(0, 17),
      discount_percent: clampPercent(input.discount_percent),
      allowed_category_ids: sanitizeUuidArray(input.allowed_category_ids),
      allowed_ips: sanitizeIps(input.allowed_ips),
      notes: typeof input.notes === "string" ? input.notes.slice(0, 500) : null,
      created_by: adminId,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { success: true, id: data.id, api_key: raw };
}

export async function updateAdminResellerKey(sessionToken: string | null, input: Record<string, unknown>) {
  await requireAdmin(sessionToken);
  const id = String(input.id || "");
  if (!id) throw new Error("id requis");
  const updates: Record<string, unknown> = {};
  if (typeof input.label === "string") updates.label = input.label.trim().slice(0, 80);
  if (input.discount_percent !== undefined) updates.discount_percent = clampPercent(input.discount_percent);
  if (input.allowed_category_ids !== undefined) updates.allowed_category_ids = sanitizeUuidArray(input.allowed_category_ids);
  if (input.allowed_ips !== undefined) updates.allowed_ips = sanitizeIps(input.allowed_ips);
  if (input.is_active !== undefined) updates.is_active = !!input.is_active;
  if (input.notes !== undefined) updates.notes = typeof input.notes === "string" ? input.notes.slice(0, 500) : null;
  const { error } = await (supabaseAdmin as any).from("reseller_api_keys").update(updates).eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true };
}

export async function deleteAdminResellerKey(sessionToken: string | null, id: string) {
  await requireAdmin(sessionToken);
  if (!id) throw new Error("id requis");
  const { error } = await (supabaseAdmin as any).from("reseller_api_keys").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true };
}

/* -------------------------------------------------- Commandes / suivi ---- */

export async function forwardAdminResellerOrder(sessionToken: string | null, orderId: string, sourceId: string | null) {
  const adminId = await requireAdmin(sessionToken);
  if (!UUID_RE.test(orderId)) throw new Error("Commande invalide");
  if (!sourceId || !UUID_RE.test(sourceId)) throw new Error("Fournisseur inconnu pour cette commande");
  const { forwardOrderToSource } = await import("@/lib/server/reseller-forward.server");
  const result = await forwardOrderToSource(supabaseAdmin as any, { orderId, sourceId, sentBy: adminId });
  if (!result.ok) throw new Error(result.error || "Envoi impossible");
  return { success: true, items_sent: result.items_sent, shipping_fields_sent: result.shipping_fields_sent };
}

export async function setAdminResellerSaleTracking(
  sessionToken: string | null,
  saleId: string,
  trackingNumber: unknown,
  trackingMessage: unknown,
) {
  await requireAdmin(sessionToken);
  const db = supabaseAdmin as any;
  const { cleanRef, cleanText, safeFetch } = await import("@/lib/server/reseller-guard.server");
  if (!UUID_RE.test(saleId)) throw new Error("Vente invalide");
  const tracking = cleanRef(trackingNumber, 120) || "";
  const message = cleanText(trackingMessage, 2000) || "";
  if (!tracking && !message) throw new Error("Renseignez un suivi ou un message");

  const { data: current } = await db
    .from("reseller_sales")
    .select("fulfillment_status, status")
    .eq("id", saleId)
    .maybeSingle();
  const ful = String(current?.fulfillment_status || "").toLowerCase();
  const closed = ["livrée", "livree", "annulée", "annulee"].includes(ful);
  if (closed && String(current?.status || "").toLowerCase() === "received") {
    throw new Error("Commande livrée et payée : le suivi n'est plus modifiable");
  }

  const now = new Date().toISOString();
  const fulfillment = tracking ? "expédiée" : "en cours";
  const { data: sale, error } = await db
    .from("reseller_sales")
    .update({
      tracking_number: tracking || null,
      tracking_message: message || null,
      tracking_sent_at: now,
      fulfillment_status: fulfillment,
      updated_at: now,
    })
    .eq("id", saleId)
    .select("id, remote_order_ref, callback_url, callback_secret")
    .maybeSingle();
  if (error) throw new Error(error.message);

  let pushed = false;
  let pushError: string | null = null;
  if (sale?.callback_url && sale?.callback_secret) {
    try {
      const res = await safeFetch(String(sale.callback_url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_ref: sale.remote_order_ref,
          secret: sale.callback_secret,
          tracking_number: tracking || null,
          tracking_message: message || null,
          fulfillment_status: fulfillment,
        }),
      });
      const txt = await res.text();
      if (!res.ok) {
        let parsed: any = {};
        try { parsed = JSON.parse(txt); } catch { /* ignore */ }
        throw new Error(parsed?.error || `HTTP ${res.status}`);
      }
      pushed = true;
    } catch (e: any) {
      pushError = String(e?.message || "Envoi automatique impossible").slice(0, 300);
    }
    await db
      .from("reseller_sales")
      .update({ tracking_pushed_at: pushed ? now : null, tracking_push_error: pushError })
      .eq("id", saleId);
  }

  return { success: true, tracking_sent_at: now, pushed, push_error: pushError };
}

export async function syncAdminResellerForwardTracking(sessionToken: string | null, orderId: string, sourceId: string) {
  const adminId = await requireAdmin(sessionToken);
  const db = supabaseAdmin as any;
  if (!UUID_RE.test(orderId) || !UUID_RE.test(sourceId)) throw new Error("Paramètres invalides");

  const { cleanRef, cleanText, resellerFetch } = await import("@/lib/server/reseller-guard.server");
  const { decryptAES } = await import("@/lib/crypto/aes.server");
  const { deliverTrackingToTicket } = await import("@/lib/server/reseller-ticket.server");

  const { data: source } = await db
    .from("reseller_sources")
    .select("id, label, base_url, api_key_encrypted, is_active")
    .eq("id", sourceId)
    .maybeSingle();
  if (!source) throw new Error("Fournisseur introuvable");
  if (source.is_active === false) throw new Error("Fournisseur désactivé");

  const { data: fwdRow } = await db
    .from("reseller_order_forwards")
    .select("id, status")
    .eq("order_id", orderId)
    .eq("source_id", sourceId)
    .maybeSingle();
  if (!fwdRow) throw new Error("Commande non transmise à ce fournisseur");

  let payload: any = null;
  try {
    const apiKey = await decryptAES(source.api_key_encrypted);
    const res = await resellerFetch(String(source.base_url), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
      body: JSON.stringify({ action: "order_status", remote_order_ref: orderId }),
    });
    const text = await res.text();
    try { payload = JSON.parse(text); } catch { payload = null; }
    if (!res.ok) throw new Error(payload?.error || `HTTP ${res.status}`);
  } catch (e: any) {
    throw new Error(String(e?.message || "Synchronisation impossible").slice(0, 300));
  }

  const tracking = cleanRef(payload?.tracking_number, 120);
  const message = cleanText(payload?.tracking_message, 2000);
  await db
    .from("reseller_order_forwards")
    .update({
      tracking_number: tracking,
      tracking_message: message,
      tracking_received_at: tracking || message ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("order_id", orderId)
    .eq("source_id", sourceId);

  const auto = await deliverTrackingToTicket(db, { orderId, sourceId, senderId: adminId });
  return {
    success: true,
    tracking_number: tracking,
    tracking_message: message,
    fulfillment_status: payload?.fulfillment_status ?? null,
    ticket_sent: auto.sent,
  };
}

export async function sendAdminResellerTrackingToTicket(sessionToken: string | null, orderId: string, sourceId: string) {
  const adminId = await requireAdmin(sessionToken);
  if (!UUID_RE.test(orderId) || !UUID_RE.test(sourceId)) throw new Error("Paramètres invalides");
  const { deliverTrackingToTicket } = await import("@/lib/server/reseller-ticket.server");
  const res = await deliverTrackingToTicket(supabaseAdmin as any, {
    orderId,
    sourceId,
    senderId: adminId,
    force: true,
  });
  if (!res.sent) throw new Error(res.reason || "Envoi impossible");
  return { success: true, ticket_id: res.ticket_id, sent_at: res.sent_at };
}
