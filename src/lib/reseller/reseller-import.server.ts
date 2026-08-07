/**
 * Module revendeur (côté acheteur) : connexion à la `reseller-api` d'une
 * boutique fournisseur et import de ses produits.
 *
 * Portage TanStack Start de l'edge function `admin-reseller-import`.
 * Helpers serveur uniquement — jamais importé depuis le client.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin, decryptAES as decryptField } from "@/lib/server/session.server";
import { encryptAES } from "@/lib/crypto/aes.server";
import { checkOutboundUrl, cleanText, resellerFetch } from "@/lib/server/reseller-guard.server";

const db = () => supabaseAdmin as any;

async function normalizeUrl(raw: unknown): Promise<string | null> {
  let v = String(raw || "").trim();
  if (!v) return null;
  if (!/^https:\/\//i.test(v)) return null;
  v = v.replace(/\/+$/, "");
  if (!/\/reseller-api$/i.test(v)) {
    v = `${v}/functions/v1/reseller-api`.replace(/functions\/v1\/functions\/v1/, "functions/v1");
  }
  const check = await checkOutboundUrl(v.slice(0, 500));
  return check.ok ? check.url : null;
}

function maskKey(k: string) {
  return k.length <= 12 ? "•".repeat(k.length) : `${k.slice(0, 12)}…${k.slice(-4)}`;
}

async function callSupplier(baseUrl: string, apiKey: string, payload: Record<string, unknown>) {
  const res = await resellerFetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { error: text.slice(0, 200) };
  }
  if (!res.ok) throw new Error(data?.error || `Fournisseur: HTTP ${res.status}`);
  return data;
}

async function loadSource(id: string) {
  const { data } = await db().from("reseller_sources").select("*").eq("id", id).maybeSingle();
  if (!data) throw new Error("Source revendeur introuvable");
  const apiKey = await decryptField(data.api_key_encrypted);
  return { ...data, apiKey };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Normalisation des libellés de déclinaison (emojis composés, espaces, casse). */
function norm(v: unknown): string {
  return String(v ?? "")
    .normalize("NFC")
    .replace(/[\u200b-\u200f\u2060\ufe00-\ufe0f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Prix d'achat fournisseur par déclinaison, clé "groupe|label". */
function buildVariantCosts(p: any): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (group: string, label: unknown, v: any) => {
    const promo = Number(v?.promo_price);
    const regular = Number(v?.reseller_price);
    const c = Number.isFinite(promo) && promo > 0 ? promo : regular;
    const key = `${group}|${String(label ?? "").trim().toLowerCase()}`;
    if (Number.isFinite(c) && c > 0) out[key] = round2(c);
  };
  for (const g of Array.isArray(p?.variant_groups) ? p.variant_groups : []) {
    const gname = String(g?.name ?? "").trim().toLowerCase();
    for (const v of Array.isArray(g?.variants) ? g.variants : []) put(gname, v?.label, v);
  }
  for (const v of Array.isArray(p?.variants) ? p.variants : []) put("", v?.label, v);
  return out;
}

/** N'accepte que des URLs média http(s). */
function safeMediaUrls(list: unknown, max = 20): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, max)
    .map((u) => (typeof u === "string" ? u.trim() : ""))
    .filter((u) => /^https?:\/\/[^\s<>"']+$/i.test(u))
    .map((u) => u.slice(0, 800));
}

const ALLOWED_PRODUCT_TYPES = ["ENVOIE POSTAL", "SERVICES", "MEET-UP", "LIVRAISON"];

function safeProductType(raw: unknown): string {
  const parts = String(raw || "")
    .toUpperCase()
    .split(",")
    .map((s) => s.trim())
    .filter((t) => ALLOWED_PRODUCT_TYPES.includes(t));
  return parts.length ? [...new Set(parts)].join(", ") : "ENVOIE POSTAL";
}

const KEY_RE = /^rsk_live_[A-Za-z0-9]{16,80}$/;

/* ------------------------------ sources ------------------------------ */

export async function sourceList(token: unknown) {
  await requireAdmin(token);
  const { data } = await db()
    .from("reseller_sources")
    .select(
      "id, label, base_url, key_prefix, is_active, default_markup_percent, last_sync_at, created_at, payout_enabled, payout_addresses, payout_addresses_synced_at, payout_max_eur",
    )
    .order("created_at", { ascending: false });
  return { success: true, sources: data || [] };
}

export async function sourceSave(token: unknown, body: Record<string, any>) {
  const admin = await requireAdmin(token);
  const label = String(body.label || "").trim().slice(0, 80);
  if (!label) throw new Error("Nom requis");
  const url = await normalizeUrl(body.base_url);
  if (!url) throw new Error("URL du fournisseur invalide (https requis)");
  const markup = Math.max(0, Math.min(500, Number(body.default_markup_percent) || 0));
  const rawKey = typeof body.api_key === "string" ? body.api_key.trim() : "";

  const payoutFields: Record<string, unknown> = {};
  if (body.payout_enabled !== undefined) payoutFields.payout_enabled = !!body.payout_enabled;
  if (body.payout_max_eur !== undefined) {
    payoutFields.payout_max_eur = Math.max(0, Math.min(100000, Number(body.payout_max_eur) || 0));
  }

  if (body.id) {
    const updates: Record<string, unknown> = {
      label,
      base_url: url,
      default_markup_percent: markup,
      is_active: body.is_active === undefined ? true : !!body.is_active,
      updated_by: admin.id,
      ...payoutFields,
    };
    if (rawKey) {
      if (!KEY_RE.test(rawKey)) throw new Error("Format de clé invalide");
      updates.api_key_encrypted = await encryptAES(rawKey);
      updates.key_prefix = rawKey.slice(0, 17);
    }
    const { error } = await db().from("reseller_sources").update(updates).eq("id", body.id);
    if (error) throw new Error(error.message);
    return { success: true, id: body.id };
  }

  if (!KEY_RE.test(rawKey)) throw new Error("Clé API revendeur requise");
  const { data, error } = await db()
    .from("reseller_sources")
    .insert({
      label,
      base_url: url,
      api_key_encrypted: await encryptAES(rawKey),
      key_prefix: rawKey.slice(0, 17),
      default_markup_percent: markup,
      updated_by: admin.id,
      ...payoutFields,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { success: true, id: data.id };
}

export async function sourceDelete(token: unknown, id: string) {
  await requireAdmin(token);
  if (!id) throw new Error("id requis");
  const { error } = await db().from("reseller_sources").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true };
}

export async function testConnection(token: unknown, id: string) {
  await requireAdmin(token);
  const src = await loadSource(String(id || ""));
  try {
    const res = await callSupplier(src.base_url, src.apiKey, { action: "ping" });
    return { success: true, ok: true, shop: res.shop, key: res.key, masked: maskKey(src.apiKey) };
  } catch (e: any) {
    return { success: true, ok: false, message: e?.message || "Connexion impossible" };
  }
}

/* ------------------------------ catalogue ------------------------------ */

export async function fetchCatalog(token: unknown, sourceId: string) {
  await requireAdmin(token);
  const src = await loadSource(String(sourceId || ""));
  const res = await callSupplier(src.base_url, src.apiKey, { action: "catalog" });

  const { data: imported } = await db()
    .from("products")
    .select("id, reseller_source_id, reseller_remote_id, reseller_meta")
    .or("reseller_remote_id.not.is.null,reseller_source_id.not.is.null,reseller_meta.not.is.null");

  const importedIds: string[] = [];
  for (const r of (imported || []) as any[]) {
    const meta = r.reseller_meta || {};
    const belongs =
      r.reseller_source_id === src.id ||
      (!r.reseller_source_id && meta.supplier_label && meta.supplier_label === src.label);
    if (!belongs) continue;
    let remoteId = r.reseller_remote_id;
    if (!remoteId && meta.supplier_name) {
      const match = (res.products || []).find((x: any) => x.name === meta.supplier_name);
      if (match) remoteId = match.id;
    }
    if (remoteId) importedIds.push(remoteId);
    if (!r.reseller_source_id || (remoteId && !r.reseller_remote_id)) {
      await db()
        .from("products")
        .update({ reseller_source_id: src.id, reseller_remote_id: remoteId ?? r.reseller_remote_id })
        .eq("id", r.id);
    }
  }

  const { data: cats } = await db().from("categories").select("id, name, sort_order").order("sort_order");
  const localCategories = await Promise.all(
    (cats || []).map(async (c: any) => ({ id: c.id, name: await decryptField(c.name) })),
  );

  await db().from("reseller_sources").update({ last_sync_at: new Date().toISOString() }).eq("id", src.id);

  return {
    success: true,
    discount_percent: res.discount_percent ?? 0,
    categories: res.categories || [],
    subcategories: res.subcategories || [],
    products: res.products || [],
    imported_ids: importedIds,
    local_categories: localCategories,
    default_markup_percent: Number(src.default_markup_percent) || 0,
  };
}

/* ------------------------------ import ------------------------------ */

export async function importProduct(token: unknown, body: Record<string, any>) {
  await requireAdmin(token);
  const src = await loadSource(String(body.source_id || ""));
  const remoteId = String(body.remote_id || "");
  if (!remoteId) throw new Error("remote_id requis");

  const markup = Math.max(0, Math.min(500, Number(body.markup_percent) || 0));
  let categoryId = body.category_id || null;
  const subcategoryId = body.subcategory_id || null;

  const remoteCatName = cleanText(String(body.category_name || ""), 120);
  if (!categoryId && remoteCatName) {
    const { data: allCats } = await db().from("categories").select("id, name, sort_order");
    for (const c of (allCats || []) as any[]) {
      const plain = await decryptField(c.name);
      if (plain.trim().toLowerCase() === remoteCatName.trim().toLowerCase()) {
        categoryId = c.id;
        break;
      }
    }
    if (!categoryId) {
      const nextOrder = Math.max(0, ...((allCats || []) as any[]).map((c) => Number(c.sort_order) || 0)) + 1;
      const { data: created } = await db()
        .from("categories")
        .insert({ name: await encryptAES(remoteCatName), sort_order: nextOrder })
        .select("id")
        .single();
      categoryId = created?.id || null;
    }
  }

  const { data: existing } = await db()
    .from("products")
    .select("id")
    .eq("reseller_source_id", src.id)
    .eq("reseller_remote_id", remoteId)
    .maybeSingle();
  if (existing) throw new Error("Ce produit est déjà importé");

  const res = await callSupplier(src.base_url, src.apiKey, { action: "catalog" });
  const p = (res.products || []).find((x: any) => x.id === remoteId);
  if (!p) throw new Error("Produit introuvable chez le fournisseur");

  const base = Number(p.reseller_price) || 0;
  const finalPrice = round2(base * (1 + markup / 100));
  const images = safeMediaUrls(Array.isArray(p.image_urls) && p.image_urls.length ? p.image_urls : [p.image_url]);
  const videos = safeMediaUrls(p.video_urls, 10);
  const safeName = cleanText(p.name, 200) || "Produit revendeur";
  const safeDescription = cleanText(p.description, 5000);

  const { data: maxOrder } = await db()
    .from("products")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: newProd, error } = await db()
    .from("products")
    .insert({
      name: await encryptAES(safeName),
      description: safeDescription ? await encryptAES(safeDescription) : null,
      price: finalPrice,
      image_url: images[0] || null,
      image_urls: images,
      image_group_ids: images.map(() => ""),
      video_urls: videos,
      video_group_ids: videos.map(() => ""),
      product_type: safeProductType(p.product_type),
      is_pinned: false,
      stats_public: false,
      sort_order: (maxOrder?.sort_order ?? 0) + 1,
      reseller_source_id: src.id,
      reseller_remote_id: remoteId,
      reseller_meta: {
        supplier_label: src.label,
        supplier_name: safeName,
        reseller_price: base,
        public_price: p.public_price,
        markup_percent: markup,
        variant_costs: buildVariantCosts(p),
        imported_at: new Date().toISOString(),
      },
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  if (categoryId) await db().from("product_categories").insert({ product_id: newProd.id, category_id: categoryId });
  if (subcategoryId) {
    await db().from("product_subcategories").insert({ product_id: newProd.id, subcategory_id: subcategoryId });
  }

  const groups = Array.isArray(p.variant_groups) ? p.variant_groups : [];
  let gi = 0;
  for (const g of groups) {
    const { data: grp } = await db()
      .from("product_variant_groups")
      .insert({ product_id: newProd.id, name: cleanText(g.name, 120), sort_order: gi++ })
      .select("id")
      .single();
    let vi = 0;
    for (const v of g.variants || []) {
      await db().from("product_variants").insert({
        product_id: newProd.id,
        group_id: grp?.id ?? null,
        label: cleanText(v.label, 120) || "Variante",
        price: round2((Number(v.reseller_price) || 0) * (1 + markup / 100)),
        promo_price: v.promo_price != null ? round2(Number(v.promo_price) * (1 + markup / 100)) : null,
        sort_order: vi++,
      });
    }
  }
  let fi = 0;
  for (const v of Array.isArray(p.variants) ? p.variants : []) {
    await db().from("product_variants").insert({
      product_id: newProd.id,
      label: cleanText(v.label, 120) || "Variante",
      price: round2((Number(v.reseller_price) || 0) * (1 + markup / 100)),
      promo_price: v.promo_price != null ? round2(Number(v.promo_price) * (1 + markup / 100)) : null,
      sort_order: fi++,
    });
  }

  return { success: true, id: newProd.id, price: finalPrice };
}

/* ---------------- audit / réparation des déclinaisons ---------------- */

export async function auditVariants(
  token: unknown,
  opts: { sourceId?: string | null; dryRun: boolean; prune?: boolean },
) {
  await requireAdmin(token);
  const dryRun = opts.dryRun;
  const onlySource = String(opts.sourceId || "");
  const { data: sources } = await db().from("reseller_sources").select("*");
  const list = ((sources || []) as any[]).filter((s) => !onlySource || s.id === onlySource);

  const report: any[] = [];
  let addedGroups = 0;
  let addedVariants = 0;
  let removedVariants = 0;

  for (const raw of list) {
    let apiKey = "";
    try {
      apiKey = await decryptField(raw.api_key_encrypted);
    } catch {
      continue;
    }
    let remote: any;
    try {
      remote = await callSupplier(raw.base_url, apiKey, { action: "catalog" });
    } catch (e: any) {
      report.push({ source: raw.label, error: e?.message || "injoignable" });
      continue;
    }
    const byRemoteId = new Map<string, any>();
    for (const p of remote?.products || []) byRemoteId.set(String(p.id), p);

    const { data: locals } = await db()
      .from("products")
      .select("id, price, reseller_remote_id, reseller_meta")
      .eq("reseller_source_id", raw.id)
      .not("reseller_remote_id", "is", null);

    for (const local of (locals || []) as any[]) {
      const p = byRemoteId.get(String(local.reseller_remote_id));
      if (!p) continue;
      const meta = (local.reseller_meta || {}) as Record<string, any>;
      const base = Number(p.reseller_price) || 0;
      const localPrice = Number(local.price || 0);
      const markup =
        base > 0 && localPrice > 0
          ? Math.max(0, Math.min(500, round2((localPrice / base - 1) * 100)))
          : Math.max(0, Math.min(500, Number(meta.markup_percent ?? raw.default_markup_percent ?? 0) || 0));
      const factor = 1 + markup / 100;

      const [{ data: lGroups }, { data: lVars }] = await Promise.all([
        db().from("product_variant_groups").select("id, name, sort_order").eq("product_id", local.id),
        db().from("product_variants").select("id, group_id, label, sort_order").eq("product_id", local.id),
      ]);

      const groupByName = new Map<string, any>();
      for (const g of (lGroups || []) as any[]) groupByName.set(norm(g.name), g);

      const existingKeys = new Set<string>();
      for (const v of (lVars || []) as any[]) {
        const gname = v.group_id ? norm(((lGroups || []) as any[]).find((g) => g.id === v.group_id)?.name) : "";
        existingKeys.add(`${gname}|${norm(v.label)}`);
      }

      const missing: string[] = [];

      const insertVariant = async (groupId: string | null, v: any, sortOrder: number) => {
        const priceSrc = Number(v?.reseller_price);
        const price = Number.isFinite(priceSrc) ? round2(priceSrc * factor) : 0;
        await db().from("product_variants").insert({
          product_id: local.id,
          group_id: groupId,
          label: cleanText(v?.label, 120) || "Variante",
          price,
          promo_price: v?.promo_price != null ? round2(Number(v.promo_price) * factor) : null,
          sort_order: sortOrder,
        });
        addedVariants++;
      };

      const rGroups = Array.isArray(p.variant_groups) ? p.variant_groups : [];
      let gOrder = ((lGroups || []) as any[]).reduce((m, g) => Math.max(m, Number(g.sort_order) || 0), -1) + 1;
      for (const g of rGroups) {
        const gname = String(g?.name ?? "").trim();
        const gkey = norm(gname);
        let group = groupByName.get(gkey) || null;
        const rvars = Array.isArray(g?.variants) ? g.variants : [];
        const missingHere = rvars.filter((v: any) => !existingKeys.has(`${gkey}|${norm(v?.label)}`));
        if (missingHere.length === 0) continue;
        missing.push(...missingHere.map((v: any) => `${gname}|${v?.label}`));
        if (dryRun) continue;
        if (!group) {
          const { data: created } = await db()
            .from("product_variant_groups")
            .insert({ product_id: local.id, name: cleanText(gname, 120), sort_order: gOrder++ })
            .select("id, name, sort_order")
            .single();
          group = created;
          if (group) {
            groupByName.set(gkey, group);
            addedGroups++;
          }
        }
        let vOrder =
          ((lVars || []) as any[])
            .filter((v) => v.group_id === group?.id)
            .reduce((m, v) => Math.max(m, Number(v.sort_order) || 0), -1) + 1;
        for (const v of missingHere) {
          await insertVariant(group?.id ?? null, v, vOrder++);
          existingKeys.add(`${gkey}|${norm(v?.label)}`);
        }
      }

      const rFlat = Array.isArray(p.variants) ? p.variants : [];
      const missingFlat = rFlat.filter((v: any) => !existingKeys.has(`|${norm(v?.label)}`));
      if (missingFlat.length) {
        missing.push(...missingFlat.map((v: any) => String(v?.label)));
        if (!dryRun) {
          let vOrder =
            ((lVars || []) as any[])
              .filter((v) => !v.group_id)
              .reduce((m, v) => Math.max(m, Number(v.sort_order) || 0), -1) + 1;
          for (const v of missingFlat) {
            await insertVariant(null, v, vOrder++);
            existingKeys.add(`|${norm(v?.label)}`);
          }
        }
      }

      const remoteCount =
        rGroups.reduce((n: number, g: any) => n + (Array.isArray(g?.variants) ? g.variants.length : 0), 0) +
        rFlat.length;

      const remoteKeys = new Set<string>();
      for (const g of rGroups) {
        const gkey = norm(String(g?.name ?? "").trim());
        for (const v of Array.isArray(g?.variants) ? g.variants : []) remoteKeys.add(`${gkey}|${norm(v?.label)}`);
      }
      for (const v of rFlat) remoteKeys.add(`|${norm(v?.label)}`);

      const stale = ((lVars || []) as any[]).filter((v) => {
        const gname = v.group_id ? norm(((lGroups || []) as any[]).find((g) => g.id === v.group_id)?.name) : "";
        return !remoteKeys.has(`${gname}|${norm(v.label)}`);
      });
      const removed: string[] = stale.map((v) => String(v.label));
      if (removed.length && !dryRun && opts.prune === true) {
        await db()
          .from("product_variants")
          .delete()
          .in("id", stale.map((v) => v.id));
        removedVariants += stale.length;
      }

      if (missing.length || removed.length) {
        report.push({
          source: raw.label,
          product_id: local.id,
          remote_name: p.name,
          remote_variants: remoteCount,
          local_variants: (lVars || []).length,
          missing,
          removed,
        });
      }

      if (!dryRun) {
        const variantCosts = buildVariantCosts(p);
        const nextMeta: Record<string, any> = { ...meta, variant_costs: variantCosts };
        if (base > 0) nextMeta.cost_price = base;
        if (JSON.stringify(meta) !== JSON.stringify(nextMeta)) {
          await db().from("products").update({ reseller_meta: nextMeta }).eq("id", local.id);
        }
      }
    }
  }

  return {
    success: true,
    dry_run: dryRun,
    added_groups: addedGroups,
    added_variants: addedVariants,
    removed_variants: removedVariants,
    report,
  };
}

/* ------------------------- sync prix fournisseur ------------------------- */

export async function syncPrices(token: unknown, sourceId?: string | null) {
  await requireAdmin(token);
  const onlySource = String(sourceId || "");
  const { data: sources } = await db().from("reseller_sources").select("*").eq("is_active", true);
  const list = ((sources || []) as any[]).filter((s) => !onlySource || s.id === onlySource);

  let updated = 0;
  let checked = 0;
  const errors: string[] = [];

  for (const raw of list) {
    let apiKey = "";
    try {
      apiKey = await decryptField(raw.api_key_encrypted);
    } catch {
      continue;
    }
    let remote: any;
    try {
      remote = await callSupplier(raw.base_url, apiKey, { action: "catalog" });
    } catch (e: any) {
      errors.push(`${raw.label}: ${e?.message || "injoignable"}`);
      continue;
    }
    const byRemoteId = new Map<string, any>();
    for (const p of remote?.products || []) byRemoteId.set(String(p.id), p);

    const { data: locals } = await db()
      .from("products")
      .select("id, price, reseller_remote_id, reseller_meta")
      .eq("reseller_source_id", raw.id)
      .not("reseller_remote_id", "is", null);

    for (const local of (locals || []) as any[]) {
      const p = byRemoteId.get(String(local.reseller_remote_id));
      if (!p) continue;
      checked++;
      const meta = (local.reseller_meta || {}) as Record<string, any>;
      const base = round2(Number(p.reseller_price) || 0);
      const localPrice = Number(local.price || 0);

      const effMarkup =
        base > 0 && localPrice > 0
          ? Math.max(0, Math.min(500, round2((localPrice / base - 1) * 100)))
          : Math.max(0, Math.min(500, Number(meta.markup_percent ?? raw.default_markup_percent ?? 0) || 0));

      const variantCosts = buildVariantCosts(p);

      if (
        Number(meta.reseller_price) !== base ||
        Number(meta.markup_percent) !== effMarkup ||
        meta.public_price !== p.public_price ||
        JSON.stringify(meta.variant_costs || {}) !== JSON.stringify(variantCosts)
      ) {
        await db()
          .from("products")
          .update({
            reseller_meta: {
              ...meta,
              reseller_price: base,
              public_price: p.public_price,
              markup_percent: effMarkup,
              variant_costs: variantCosts,
              price_synced_at: new Date().toISOString(),
            },
          })
          .eq("id", local.id);
        updated++;
      }
    }

    await db().from("reseller_sources").update({ last_sync_at: new Date().toISOString() }).eq("id", raw.id);
  }

  return { success: true, checked, updated, errors };
}

/* ------------------------- produits importés ------------------------- */

export async function listImported(token: unknown) {
  await requireAdmin(token);
  const { data } = await db()
    .from("products")
    .select("id, price, image_url, reseller_source_id, reseller_remote_id, reseller_meta, created_at")
    .or("reseller_remote_id.not.is.null,reseller_source_id.not.is.null,reseller_meta.not.is.null")
    .order("created_at", { ascending: false });
  const products = ((data || []) as any[]).filter(
    (p) => p.reseller_remote_id || p.reseller_source_id || p.reseller_meta,
  );
  return { success: true, products };
}

export async function unlinkProduct(token: unknown, id: string) {
  await requireAdmin(token);
  if (!id) throw new Error("product_id requis");

  // Nettoyage catalogue uniquement : l'historique (commandes, factures,
  // tickets, transactions…) conserve ses propres snapshots.
  const catalogTables = [
    "cart_items",
    "product_stocks",
    "stock_movements",
    "product_subcategories",
    "product_categories",
    "product_reviews",
    "product_variants",
    "product_variant_groups",
    "discord_product_autopost_posts",
    "telegram_review_sessions",
  ];
  for (const t of catalogTables) {
    const { error: delErr } = await db().from(t).delete().eq("product_id", id);
    if (delErr) console.warn(`[unlink_product] ${t}:`, delErr.message);
  }

  const { error } = await db().from("products").delete().eq("id", id);
  if (error) {
    const { error: fallbackErr } = await db()
      .from("products")
      .update({ is_active: false, reseller_source_id: null, reseller_remote_id: null, reseller_meta: null })
      .eq("id", id);
    if (fallbackErr) throw new Error(fallbackErr.message);
    return { success: true, deactivated: true };
  }
  return { success: true, deleted: true };
}
