// Reseller-side module: connect to a supplier shop's `reseller-api` and import
// its products into this shop.
//
// Actions (admin session required):
//   source_list | source_save | source_delete | test_connection
//   catalog | import_product | list_imported | unlink_product

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { encryptAES, decryptAES } from "../_shared/aes.ts";
import { checkOutboundUrl, cleanText, resellerFetch } from "../_shared/reseller-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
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
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

async function normalizeUrl(raw: string): Promise<string | null> {
  let v = String(raw || "").trim();
  if (!v) return null;
  if (!/^https:\/\//i.test(v)) return null;
  v = v.replace(/\/+$/, "");
  if (!/\/reseller-api$/i.test(v)) v = `${v}/functions/v1/reseller-api`.replace(/functions\/v1\/functions\/v1/, "functions/v1");
  // Anti-SSRF : le fournisseur doit être une boutique publique en HTTPS.
  const check = await checkOutboundUrl(v.slice(0, 500));
  return check.ok ? check.url : null;
}

function maskKey(k: string) {
  return k.length <= 12 ? "•".repeat(k.length) : `${k.slice(0, 12)}…${k.slice(-4)}`;
}

async function callSupplier(baseUrl: string, apiKey: string, payload: Record<string, unknown>) {
  // safeFetch : HTTPS public uniquement, pas de redirection suivie, timeout.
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

async function loadSource(supabase: any, id: string) {
  const { data } = await supabase.from("reseller_sources").select("*").eq("id", id).maybeSingle();
  if (!data) throw new Error("Source revendeur introuvable");
  const apiKey = await decryptAES(data.api_key_encrypted);
  return { ...data, apiKey };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Clé de comparaison d'une déclinaison. Les libellés fournisseur contiennent
 * souvent des emojis composés (ZWJ, sélecteurs de variante) que le nettoyage
 * anti-injection retire au stockage : sans normalisation, une même déclinaison
 * paraissait manquante et était dupliquée.
 */
function norm(v: unknown): string {
  return String(v ?? "")
    .normalize("NFC")
    .replace(/[\u200b-\u200f\u2060\ufe00-\ufe0f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Prix d'achat fournisseur par déclinaison, clé "groupe|label" (minuscules).
// Permet à la page d'édition d'afficher le VRAI coût par variante (et non un
// coût déduit de la marge du produit).
function buildVariantCosts(p: any): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (group: string, label: unknown, v: any) => {
    // Une promotion fournisseur est aussi notre coût d'achat réel. Ne jamais
    // conserver le tarif barré comme coût, sinon la marge affichée et le
    // montant transmis au fournisseur sont artificiellement trop élevés.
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

/** N'accepte que des URLs média http(s) : bloque javascript:/data: et consorts. */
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    const { action, session_token } = body;

    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    /* ---------- sources ---------- */
    if (action === "source_list") {
      const { data } = await supabase
        .from("reseller_sources")
        .select(
          "id, label, base_url, key_prefix, is_active, default_markup_percent, last_sync_at, created_at, payout_enabled, payout_addresses, payout_addresses_synced_at, payout_max_eur",
        )
        .order("created_at", { ascending: false });
      return json({ success: true, sources: data || [] });
    }

    if (action === "source_save") {
      const label = String(body.label || "").trim().slice(0, 80);
      if (!label) return json({ error: "Nom requis" }, 400);
      const url = await normalizeUrl(body.base_url);
      if (!url) return json({ error: "URL du fournisseur invalide (https requis)" }, 400);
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
          updated_by: admin.id as string,
          ...payoutFields,
        };
        if (rawKey) {
          if (!/^rsk_live_[A-Za-z0-9]{16,80}$/.test(rawKey)) return json({ error: "Format de clé invalide" }, 400);
          updates.api_key_encrypted = await encryptAES(rawKey);
          updates.key_prefix = rawKey.slice(0, 17);
        }
        const { error } = await supabase.from("reseller_sources").update(updates).eq("id", body.id);
        if (error) return json({ error: error.message }, 500);
        return json({ success: true, id: body.id });
      }

      if (!/^rsk_live_[A-Za-z0-9]{16,80}$/.test(rawKey)) return json({ error: "Clé API revendeur requise" }, 400);
      const { data, error } = await supabase
        .from("reseller_sources")
        .insert({
          label,
          base_url: url,
          api_key_encrypted: await encryptAES(rawKey),
          key_prefix: rawKey.slice(0, 17),
          default_markup_percent: markup,
          updated_by: admin.id as string,
          ...payoutFields,
        })
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, id: data.id });
    }


    if (action === "source_delete") {
      const id = String(body.id || "");
      if (!id) return json({ error: "id requis" }, 400);
      const { error } = await supabase.from("reseller_sources").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "test_connection") {
      const src = await loadSource(supabase, String(body.id || ""));
      try {
        const res = await callSupplier(src.base_url, src.apiKey, { action: "ping" });
        return json({ success: true, ok: true, shop: res.shop, key: res.key, masked: maskKey(src.apiKey) });
      } catch (e: any) {
        return json({ success: true, ok: false, message: e?.message || "Connexion impossible" });
      }
    }

    /* ---------- catalog ---------- */
    if (action === "catalog") {
      const src = await loadSource(supabase, String(body.source_id || ""));
      const res = await callSupplier(src.base_url, src.apiKey, { action: "catalog" });

      // Produits déjà importés : on tolère les liens partiels (modification du produit,
      // source recréée, remote_id perdu) en retombant sur reseller_meta.
      const { data: imported } = await supabase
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
        // auto-réparation du lien fournisseur
        if (!r.reseller_source_id || (remoteId && !r.reseller_remote_id)) {
          await supabase
            .from("products")
            .update({ reseller_source_id: src.id, reseller_remote_id: remoteId ?? r.reseller_remote_id })
            .eq("id", r.id);
        }
      }


      // local categories for the import selector
      const { data: cats } = await supabase.from("categories").select("id, name, sort_order").order("sort_order");
      const localCategories = await Promise.all(
        (cats || []).map(async (c: any) => ({ id: c.id, name: await decryptAES(c.name) })),
      );

      await supabase.from("reseller_sources").update({ last_sync_at: new Date().toISOString() }).eq("id", src.id);

      return json({
        success: true,
        discount_percent: res.discount_percent ?? 0,
        categories: res.categories || [],
        subcategories: res.subcategories || [],
        products: res.products || [],
        imported_ids: importedIds,
        local_categories: localCategories,
        default_markup_percent: Number(src.default_markup_percent) || 0,
      });
    }

    /* ---------- import ---------- */
    if (action === "import_product") {
      const src = await loadSource(supabase, String(body.source_id || ""));
      const remoteId = String(body.remote_id || "");
      if (!remoteId) return json({ error: "remote_id requis" }, 400);

      const markup = Math.max(0, Math.min(500, Number(body.markup_percent) || 0));
      let categoryId = body.category_id || null;
      const subcategoryId = body.subcategory_id || null;

      // Catégorie fournisseur : on retrouve (ou crée) la catégorie locale de même nom.
      const remoteCatName = cleanText(String(body.category_name || ""), 120);
      if (!categoryId && remoteCatName) {
        const { data: allCats } = await supabase.from("categories").select("id, name, sort_order");
        for (const c of (allCats || []) as any[]) {
          const plain = await decryptAES(c.name);
          if (plain.trim().toLowerCase() === remoteCatName.trim().toLowerCase()) {
            categoryId = c.id;
            break;
          }
        }
        if (!categoryId) {
          const nextOrder =
            Math.max(0, ...((allCats || []) as any[]).map((c) => Number(c.sort_order) || 0)) + 1;
          const { data: created } = await supabase
            .from("categories")
            .insert({ name: await encryptAES(remoteCatName), sort_order: nextOrder })
            .select("id")
            .single();
          categoryId = created?.id || null;
        }
      }


      const { data: existing } = await supabase
        .from("products")
        .select("id")
        .eq("reseller_source_id", src.id)
        .eq("reseller_remote_id", remoteId)
        .maybeSingle();
      if (existing) return json({ error: "Ce produit est déjà importé" }, 409);

      const res = await callSupplier(src.base_url, src.apiKey, { action: "catalog" });
      const p = (res.products || []).find((x: any) => x.id === remoteId);
      if (!p) return json({ error: "Produit introuvable chez le fournisseur" }, 404);

      const base = Number(p.reseller_price) || 0;
      const finalPrice = round2(base * (1 + markup / 100));
      const images: string[] = safeMediaUrls(
        Array.isArray(p.image_urls) && p.image_urls.length ? p.image_urls : [p.image_url],
      );
      const videos: string[] = safeMediaUrls(p.video_urls, 10);
      // Contenu provenant d'une autre boutique : nettoyage anti-injection avant
      // stockage (le nom/description sont ensuite rendus dans notre boutique).
      const safeName = cleanText(p.name, 200) || "Produit revendeur";
      const safeDescription = cleanText(p.description, 5000);

      const { data: maxOrder } = await supabase
        .from("products")
        .select("sort_order")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { data: newProd, error } = await supabase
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
        } as any)
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);

      if (categoryId) await supabase.from("product_categories").insert({ product_id: newProd.id, category_id: categoryId });
      if (subcategoryId)
        await supabase.from("product_subcategories").insert({ product_id: newProd.id, subcategory_id: subcategoryId });

      // variants (grouped + ungrouped)
      const groups = Array.isArray(p.variant_groups) ? p.variant_groups : [];
      let gi = 0;
      for (const g of groups) {
        const { data: grp } = await supabase
          .from("product_variant_groups")
          .insert({ product_id: newProd.id, name: cleanText(g.name, 120), sort_order: gi++ })
          .select("id")
          .single();
        let vi = 0;
        for (const v of g.variants || []) {
          await supabase.from("product_variants").insert({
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
        await supabase.from("product_variants").insert({
          product_id: newProd.id,
          label: cleanText(v.label, 120) || "Variante",
          price: round2((Number(v.reseller_price) || 0) * (1 + markup / 100)),
          promo_price: v.promo_price != null ? round2(Number(v.promo_price) * (1 + markup / 100)) : null,
          sort_order: fi++,
        });
      }

      return json({ success: true, id: newProd.id, price: finalPrice });
    }

    /* ---------- audit / réparation des déclinaisons manquantes ----------
       Compare, pour chaque produit importé d'une source, les déclinaisons
       présentes chez le fournisseur et celles réellement stockées ici.
       `dry_run: true` renvoie seulement le rapport, sans rien écrire.        */
    if (action === "variants_audit" || action === "variants_repair") {
      const dryRun = action === "variants_audit" || body.dry_run === true;
      const onlySource = String(body.source_id || "");
      const { data: sources } = await supabase.from("reseller_sources").select("*");
      const list = (sources || []).filter((s: any) => !onlySource || s.id === onlySource);

      const report: any[] = [];
      let addedGroups = 0;
      let addedVariants = 0;
      let removedVariants = 0;

      for (const raw of list as any[]) {
        let apiKey = "";
        try {
          apiKey = await decryptAES(raw.api_key_encrypted);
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

        const { data: locals } = await supabase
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
          // Marge appliquée UNIQUEMENT aux nouvelles déclinaisons.
          // Elle est déduite du prix de vente actuel (donc de la marge réelle
          // choisie par l'admin) sans jamais être réécrite en base.
          const markup =
            base > 0 && localPrice > 0
              ? Math.max(0, Math.min(500, round2((localPrice / base - 1) * 100)))
              : Math.max(0, Math.min(500, Number(meta.markup_percent ?? raw.default_markup_percent ?? 0) || 0));
          const factor = 1 + markup / 100;

          const [{ data: lGroups }, { data: lVars }] = await Promise.all([
            supabase.from("product_variant_groups").select("id, name, sort_order").eq("product_id", local.id),
            supabase.from("product_variants").select("id, group_id, label, sort_order").eq("product_id", local.id),
          ]);

          const groupByName = new Map<string, any>();
          for (const g of (lGroups || []) as any[]) {
            groupByName.set(norm(g.name), g);
          }
          const existingKeys = new Set<string>();
          for (const v of (lVars || []) as any[]) {
            const gname = v.group_id
              ? norm(((lGroups || []) as any[]).find((g) => g.id === v.group_id)?.name)
              : "";
            existingKeys.add(`${gname}|${norm(v.label)}`);
          }

          const missing: string[] = [];

          const insertVariant = async (groupId: string | null, v: any, sortOrder: number) => {
            const priceSrc = Number(v?.reseller_price);
            const price = Number.isFinite(priceSrc) ? round2(priceSrc * factor) : 0;
            await supabase.from("product_variants").insert({
              product_id: local.id,
              group_id: groupId,
              label: cleanText(v?.label, 120) || "Variante",
              price,
              promo_price: v?.promo_price != null ? round2(Number(v.promo_price) * factor) : null,
              sort_order: sortOrder,
            });
            addedVariants++;
          };

          // Déclinaisons groupées
          const rGroups = Array.isArray(p.variant_groups) ? p.variant_groups : [];
          let gOrder = ((lGroups || []) as any[]).reduce((m, g) => Math.max(m, Number(g.sort_order) || 0), -1) + 1;
          for (const g of rGroups) {
            const gname = String(g?.name ?? "").trim();
            const gkey = norm(gname);
            let group = groupByName.get(gkey) || null;
            const rvars = Array.isArray(g?.variants) ? g.variants : [];
            const missingHere = rvars.filter(
              (v: any) => !existingKeys.has(`${gkey}|${norm(v?.label)}`),
            );
            if (missingHere.length === 0) continue;
            missing.push(...missingHere.map((v: any) => `${gname}|${v?.label}`));
            if (dryRun) continue;
            if (!group) {
              const { data: created } = await supabase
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

          // Déclinaisons simples (hors groupe)
          const rFlat = Array.isArray(p.variants) ? p.variants : [];
          const missingFlat = rFlat.filter(
            (v: any) => !existingKeys.has(`|${norm(v?.label)}`),
          );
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

          // Déclinaisons supprimées chez le fournisseur : signalées, et
          // retirées uniquement si `prune: true` est demandé explicitement.
          const remoteKeys = new Set<string>();
          for (const g of rGroups) {
            const gkey = norm(String(g?.name ?? "").trim());
            for (const v of Array.isArray(g?.variants) ? g.variants : []) {
              remoteKeys.add(`${gkey}|${norm(v?.label)}`);
            }
          }
          for (const v of rFlat) remoteKeys.add(`|${norm(v?.label)}`);

          const stale = ((lVars || []) as any[]).filter((v) => {
            const gname = v.group_id
              ? norm(((lGroups || []) as any[]).find((g) => g.id === v.group_id)?.name)
              : "";
            return !remoteKeys.has(`${gname}|${norm(v.label)}`);
          });
          const removed: string[] = stale.map((v) => String(v.label));
          if (removed.length && !dryRun && body.prune === true) {
            await supabase.from("product_variants").delete().in("id", stale.map((v) => v.id));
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

          // Seul le coût d'achat fournisseur est rafraîchi.
          // Les prix de vente locaux (produit et déclinaisons existantes) et la
          // marge enregistrée ne sont JAMAIS réécrits ici.
          if (!dryRun) {
            const variantCosts = buildVariantCosts(p);
            const nextMeta: Record<string, any> = { ...meta, variant_costs: variantCosts };
            if (base > 0) nextMeta.cost_price = base;
            if (JSON.stringify(meta) !== JSON.stringify(nextMeta)) {
              await supabase.from("products").update({ reseller_meta: nextMeta }).eq("id", local.id);
            }
          }
        }
      }

      return json({ success: true, dry_run: dryRun, added_groups: addedGroups, added_variants: addedVariants, removed_variants: removedVariants, report });
    }

    /* ---------- sync des prix fournisseur ---------- */
    if (action === "sync_prices") {
      const onlySource = String(body.source_id || "");
      const { data: sources } = await supabase
        .from("reseller_sources")
        .select("*")
        .eq("is_active", true);
      const list = (sources || []).filter((s: any) => !onlySource || s.id === onlySource);

      let updated = 0;
      let checked = 0;
      const errors: string[] = [];

      for (const raw of list as any[]) {
        let apiKey = "";
        try {
          apiKey = await decryptAES(raw.api_key_encrypted);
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

        const { data: locals } = await supabase
          .from("products")
          .select("id, price, reseller_remote_id, reseller_meta")
          .eq("reseller_source_id", raw.id)
          .not("reseller_remote_id", "is", null);

        for (const local of (locals || []) as any[]) {
          const p = byRemoteId.get(String(local.reseller_remote_id));
          if (!p) continue;
          checked++;
          const meta = (local.reseller_meta || {}) as Record<string, unknown>;
          const base = round2(Number(p.reseller_price) || 0);
          const localPrice = Number(local.price || 0);
          let touched = false;

          // IMPORTANT : on ne touche JAMAIS aux prix de revente configurés dans la
          // boutique. Seul le prix d'achat fournisseur est resynchronisé, et la marge
          // est recalculée pour rester cohérente avec le prix de vente local.
          const effMarkup =
            base > 0 && localPrice > 0
              ? Math.max(0, Math.min(500, round2((localPrice / base - 1) * 100)))
              : Math.max(
                  0,
                  Math.min(500, Number(meta.markup_percent ?? raw.default_markup_percent ?? 0) || 0),
                );

          const variantCosts = buildVariantCosts(p);

          if (
            Number(meta.reseller_price) !== base ||
            Number(meta.markup_percent) !== effMarkup ||
            meta.public_price !== p.public_price ||
            JSON.stringify(meta.variant_costs || {}) !== JSON.stringify(variantCosts)
          ) {
            await supabase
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
            touched = true;
          }

          if (touched) updated++;
        }



        await supabase
          .from("reseller_sources")
          .update({ last_sync_at: new Date().toISOString() })
          .eq("id", raw.id);
      }

      return json({ success: true, checked, updated, errors });
    }

    if (action === "list_imported") {
      // Un produit reste "importé" tant qu'il garde une trace fournisseur,
      // même si le produit a été modifié / le lien partiellement perdu.
      const { data } = await supabase
        .from("products")
        .select("id, price, image_url, reseller_source_id, reseller_remote_id, reseller_meta, created_at")
        .or("reseller_remote_id.not.is.null,reseller_source_id.not.is.null,reseller_meta.not.is.null")
        .order("created_at", { ascending: false });
      const products = (data || []).filter(
        (p: any) => p.reseller_remote_id || p.reseller_source_id || p.reseller_meta,
      );
      return json({ success: true, products });
    }

    if (action === "unlink_product") {
      const id = String(body.product_id || "");
      if (!id) return json({ error: "product_id requis" }, 400);

      // Nettoyage catalogue uniquement : on supprime le produit de la boutique
      // MAIS on conserve tout l'historique (order_items, factures, tickets,
      // transactions, gift_items…) qui stocke ses propres snapshots.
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
        const { error: delErr } = await supabase.from(t).delete().eq("product_id", id);
        if (delErr) console.warn(`[unlink_product] ${t}:`, delErr.message);
      }

      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) {
        // En cas de contrainte inattendue : on désactive + détache au lieu d'échouer
        const { error: fallbackErr } = await supabase
          .from("products")
          .update({ is_active: false, reseller_source_id: null, reseller_remote_id: null, reseller_meta: null })
          .eq("id", id);
        if (fallbackErr) return json({ error: fallbackErr.message }, 500);
        return json({ success: true, deactivated: true });
      }
      return json({ success: true, deleted: true });
    }



    return json({ error: "Action inconnue" }, 400);
  } catch (e: any) {
    console.error("[admin-reseller-import]", e);
    return json({ error: e?.message || "Erreur interne" }, 500);
  }
});
