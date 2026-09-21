/**
 * Server-only. Paniers envoyés via les boutons de contact externes
 * (MEET-UP / LIVRAISON). Enregistrement côté client (membre ou invité) puis
 * gestion côté administration (panel PMv2 KEY via le pont).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptAES, requireAdmin, resolveSessionUser } from "@/lib/server/session.server";

const VALID_STATUSES = ["en_attente", "payee", "livree", "annulee"] as const;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

type IncomingItem = {
  product_id?: string;
  product_name?: string;
  variant_id?: string | null;
  variant_label?: string | null;
  product_type?: string | null;
  category_name?: string | null;
  quantity?: number;
  price?: number;
};

const isUuid = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Enregistre une demande reçue par bouton de contact (membre ou invité). */
async function recordRequest(body: Record<string, any>) {
  const db = supabaseAdmin as any;

  const rawItems = Array.isArray(body.items) ? (body.items as IncomingItem[]) : [];
  if (rawItems.length === 0) throw new Error("panier_vide");
  if (rawItems.length > 100) throw new Error("panier_trop_grand");

  const sessionUser = await resolveSessionUser(body.session_token);
  let username: string | null = null;
  if (sessionUser) {
    const { data } = await db.from("app_users").select("username").eq("id", sessionUser.id).maybeSingle();
    username = data?.username ? await decryptAES(data.username) : null;
  }

  const tg = (body.telegram && typeof body.telegram === "object" ? body.telegram : {}) as Record<string, any>;
  const telegramId = Number(tg.id);

  const items = rawItems.slice(0, 100).map((it) => ({
    product_id: isUuid(it.product_id) ? it.product_id : null,
    product_name: str(it.product_name).slice(0, 300) || null,
    variant_id: isUuid(it.variant_id) ? it.variant_id : null,
    variant_label: str(it.variant_label).slice(0, 300) || null,
    product_type: str(it.product_type).slice(0, 60) || null,
    category_name: str(it.category_name).slice(0, 200) || null,
    quantity: Math.max(1, Math.min(9999, Math.trunc(num(it.quantity, 1)))),
    price: Math.max(0, num(it.price, 0)),
  }));

  const total = items.reduce((s, it) => s + it.price * it.quantity, 0);

  const formData = Array.isArray(body.form_data)
    ? (body.form_data as any[]).slice(0, 50).map((entry) => ({
        product_type: str(entry?.product_type).slice(0, 60),
        title: str(entry?.title).slice(0, 200),
        fields: Array.isArray(entry?.fields)
          ? entry.fields.slice(0, 50).map((f: any) => ({
              label: str(f?.label).slice(0, 200),
              value: str(f?.value).slice(0, 2000),
            }))
          : [],
      }))
    : [];

  const { data: created, error } = await db
    .from("contact_cart_requests")
    .insert({
      user_id: sessionUser?.id ?? null,
      username,
      is_guest: !sessionUser,
      source: Number.isFinite(telegramId) && telegramId > 0 ? "telegram" : "web",
      telegram_id: Number.isFinite(telegramId) && telegramId > 0 ? telegramId : null,
      telegram_username: str(tg.username).slice(0, 120) || null,
      telegram_first_name: str(tg.first_name).slice(0, 120) || null,
      telegram_last_name: str(tg.last_name).slice(0, 120) || null,
      contact_label: str(body.contact_label).slice(0, 200) || null,
      contact_platform: str(body.contact_platform).slice(0, 40) || null,
      contact_url: str(body.contact_url).slice(0, 500) || null,
      total,
      items_count: items.length,
      form_data: formData,
      message: str(body.message).slice(0, 8000) || null,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  const requestId = created.id as string;
  if (items.length > 0) {
    const { error: itemsError } = await db
      .from("contact_cart_request_items")
      .insert(items.map((it) => ({ ...it, request_id: requestId })));
    if (itemsError) throw new Error(itemsError.message);
  }

  return { success: true, request_id: requestId };
}

/** Liste paginée pour l'administration. */
async function listRequests(body: Record<string, any>) {
  const db = supabaseAdmin as any;
  const page = Math.max(1, Math.trunc(num(body.page, 1)));
  const pageSize = Math.min(100, Math.max(5, Math.trunc(num(body.pageSize ?? body.page_size, 25))));
  const status = str(body.status);
  const archived = body.archived;

  let q = db
    .from("contact_cart_requests")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (status && (VALID_STATUSES as readonly string[]).includes(status)) q = q.eq("status", status);
  if (archived === true) q = q.not("archived_at", "is", null);
  else if (archived === false || archived === undefined) q = q.is("archived_at", null);

  const { data, count, error } = await q;
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as any[];
  let itemsByRequest: Record<string, any[]> = {};
  if (rows.length > 0) {
    const { data: itemRows } = await db
      .from("contact_cart_request_items")
      .select("*")
      .in("request_id", rows.map((r) => r.id));
    for (const it of (itemRows ?? []) as any[]) {
      (itemsByRequest[it.request_id] ||= []).push(it);
    }
  }

  return {
    success: true,
    items: rows.map((r) => ({ ...r, items: itemsByRequest[r.id] ?? [] })),
    total: count ?? 0,
    page,
    pageSize,
  };
}

async function requestDetail(body: Record<string, any>) {
  const db = supabaseAdmin as any;
  const id = str(body.request_id ?? body.id);
  if (!isUuid(id)) throw new Error("missing_request_id");
  const { data, error } = await db.from("contact_cart_requests").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("request_not_found");
  const { data: items } = await db
    .from("contact_cart_request_items")
    .select("*")
    .eq("request_id", id)
    .order("created_at", { ascending: true });
  return { success: true, request: { ...data, items: items ?? [] } };
}

async function setStatus(body: Record<string, any>) {
  const db = supabaseAdmin as any;
  const id = str(body.request_id ?? body.id);
  const status = str(body.status);
  if (!isUuid(id)) throw new Error("missing_request_id");
  if (!(VALID_STATUSES as readonly string[]).includes(status)) throw new Error("statut_invalide");
  const { error } = await db
    .from("contact_cart_requests")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true, status };
}

async function setArchived(body: Record<string, any>) {
  const db = supabaseAdmin as any;
  const id = str(body.request_id ?? body.id);
  if (!isUuid(id)) throw new Error("missing_request_id");
  const archived = body.archived === undefined ? true : !!body.archived;
  const { error } = await db
    .from("contact_cart_requests")
    .update({ archived_at: archived ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true, archived };
}

async function deleteRequest(body: Record<string, any>) {
  const db = supabaseAdmin as any;
  const id = str(body.request_id ?? body.id);
  if (!isUuid(id)) throw new Error("missing_request_id");
  const { error } = await db.from("contact_cart_requests").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true };
}

/** Compteurs rapides (badge de l'onglet). */
async function statsRequests() {
  const db = supabaseAdmin as any;
  const { count: pending } = await db
    .from("contact_cart_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "en_attente")
    .is("archived_at", null);
  const { count: total } = await db
    .from("contact_cart_requests")
    .select("id", { count: "exact", head: true });
  return { success: true, pending: pending ?? 0, total: total ?? 0 };
}

/* ---------------------------------------------------------------------------
 * 4.91.3 — contrôle du schéma SQL avant d'annoncer/servir les capacités.
 * ------------------------------------------------------------------------- */

const REQUIRED_COLUMNS: Record<string, string[]> = {
  contact_cart_requests: [
    "id, user_id, username, is_guest, source, telegram_id, telegram_username",
    "telegram_first_name, telegram_last_name, contact_label, contact_platform",
    "contact_url, total, items_count, form_data, message, status, archived_at",
    "created_at, updated_at",
  ],
  contact_cart_request_items: [
    "id, request_id, product_id, product_name, variant_id, variant_label",
    "product_type, category_name, quantity, price, created_at",
  ],
};

export const CONTACT_CARTS_SCHEMA_ERROR = {
  success: false as const,
  code: "contact_carts_schema_missing" as const,
  error: "Les tables SQL des paniers contact ne sont pas installées. Appliquez le kit 4.91.3.",
};

let schemaCache: { at: number; ok: boolean; missing: string[] } | null = null;

/** Vrai si les deux tables et toutes les colonnes requises existent. */
export async function contactCartsSchemaStatus(force = false) {
  if (!force && schemaCache && Date.now() - schemaCache.at < 60_000) return schemaCache;
  const db = supabaseAdmin as any;
  const missing: string[] = [];
  for (const [table, cols] of Object.entries(REQUIRED_COLUMNS)) {
    const { error } = await db.from(table).select(cols.join(", ")).limit(1);
    if (error) missing.push(`${table} (${error.message})`);
  }
  if (missing.length > 0) {
    // 4.92.0 — tenter l'installation autonome du schéma du kit avant de conclure.
    try {
      const { ensureKitSchema } = await import("@/lib/kit-schema-install.server");
      const install = await ensureKitSchema();
      if (install.success) {
        missing.length = 0;
        for (const [table, cols] of Object.entries(REQUIRED_COLUMNS)) {
          const { error } = await db.from(table).select(cols.join(", ")).limit(1);
          if (error) missing.push(`${table} (${error.message})`);
        }
      }
    } catch {
      /* installation indisponible : on reste sur le diagnostic ci-dessous */
    }
  }
  if (missing.length > 0) {
    console.error("[paniers contact] schéma incomplet :", missing.join(" | "));
  }
  schemaCache = { at: Date.now(), ok: missing.length === 0, missing };
  return schemaCache;
}

function isSchemaMissingError(e: unknown) {
  const m = (e instanceof Error ? e.message : String(e ?? "")).toLowerCase();
  return (
    m.includes("pgrst205") ||
    m.includes("42p01") ||
    m.includes("schema cache") ||
    (m.includes("does not exist") && m.includes("contact_cart"))
  );
}

/** Actions d'administration (appelées par le pont ou un admin connecté). */
export async function handleContactCartAdmin(body: Record<string, any>) {
  await requireAdmin(body?.session_token);
  const action = str(body?.action);
  try {
    switch (action) {
      case "list":
        return await listRequests(body);
      case "detail":
        return await requestDetail(body);
      case "set_status":
        return await setStatus(body);
      case "set_archived":
        return await setArchived(body);
      case "delete":
        return await deleteRequest(body);
      case "stats":
        return await statsRequests();
      default:
        throw new Error("Action inconnue");
    }
  } catch (e) {
    if (isSchemaMissingError(e)) {
      schemaCache = null;
      return CONTACT_CARTS_SCHEMA_ERROR;
    }
    throw e;
  }
}

/** Point d'entrée public côté boutique : uniquement l'enregistrement. */
export async function handleContactCartAction(body: Record<string, any>) {
  const action = str(body?.action);
  if (action === "record") {
    try {
      return await recordRequest(body ?? {});
    } catch (e) {
      if (isSchemaMissingError(e)) {
        console.error("[paniers contact] enregistrement impossible : schéma SQL absent (kit 4.91.3).");
        return CONTACT_CARTS_SCHEMA_ERROR;
      }
      throw e;
    }
  }
  return handleContactCartAdmin(body ?? {});
}
