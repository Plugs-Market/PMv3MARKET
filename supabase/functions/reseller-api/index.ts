// Public Reseller API — allows another shop (same remix architecture) to read
// this shop's catalog and resell it.
//
// Auth: header `x-reseller-key: rsk_live_...` (or Authorization: Bearer rsk_live_...)
// Actions (POST JSON { action }):
//   - ping     : validates the key, returns shop info + granted scope
//   - catalog  : returns categories / subcategories / products (+ variants)
//                with reseller prices (public price minus the key's discount)
//
// Security: keys are stored hashed (SHA-256), never in clear. Optional IP allowlist.
// Only active keys work. Every call bumps request_count / last_used_at.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decryptAES } from "../_shared/aes.ts";
import { deriveNextReceiveAddress } from "../_shared/wallet-derive.ts";
import {
  checkOutboundUrl,
  checkRateLimit,
  cleanRef,
  cleanStatus,
  cleanText,
  clientIp,
} from "../_shared/reseller-guard.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-reseller-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * Lecture paginée : PostgREST plafonne les réponses (1000 lignes par défaut).
 * Sans pagination, les boutiques revendeuses recevaient un catalogue tronqué
 * (déclinaisons manquantes sur les gros catalogues).
 */
async function fetchAll(
  build: (from: number, to: number) => any,
  pageSize = 1000,
): Promise<any[]> {
  const out: any[] = [];
  for (let page = 0; page < 200; page++) {
    const from = page * pageSize;
    const { data, error } = await build(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const rows = data || [];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

    const ip = clientIp(req);

    // Garde-fou 1 : anti brute-force sur les clés (avant toute lecture en base).
    if (!(await checkRateLimit(supabase, `reseller-api:ip:${ip}`, 240, 60))) {
      return json({ error: "Trop de requêtes, réessayez plus tard" }, 429);
    }

    const rawKey =
      req.headers.get("x-reseller-key") ||
      (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");

    if (!rawKey || !/^rsk_live_[A-Za-z0-9]{16,80}$/.test(rawKey.trim())) {
      await checkRateLimit(supabase, `reseller-api:bad:${ip}`, 20, 300);
      return json({ error: "Clé API revendeur manquante ou invalide" }, 401);
    }

    const keyHash = await sha256Hex(rawKey.trim());
    const { data: key } = await supabase
      .from("reseller_api_keys")
      .select("id, label, is_active, discount_percent, allowed_category_ids, allowed_ips")
      .eq("key_hash", keyHash)
      .maybeSingle();

    if (!key || !key.is_active) {
      // Garde-fou 2 : une clé refusée compte double, fenêtre plus stricte.
      if (!(await checkRateLimit(supabase, `reseller-api:bad:${ip}`, 20, 300))) {
        return json({ error: "Trop de tentatives refusées" }, 429);
      }
      return json({ error: "Clé API revendeur refusée" }, 403);
    }

    const allowedIps: string[] = key.allowed_ips || [];
    if (allowedIps.length > 0) {
      if (!ip || ip === "unknown" || !allowedIps.includes(ip)) {
        await checkRateLimit(supabase, `reseller-api:bad:${ip}`, 20, 300);
        return json({ error: "IP non autorisée pour cette clé" }, 403);
      }
    }

    // Garde-fou 3 : quota par clé (une boutique autorisée ne peut pas noyer l'API).
    if (!(await checkRateLimit(supabase, `reseller-api:key:${key.id}`, 600, 60))) {
      return json({ error: "Quota de requêtes dépassé pour cette clé" }, 429);
    }

    // usage tracking (non blocking)
    supabase
      .from("reseller_api_keys")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", key.id)
      .then(() => {}, () => {});

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "ping").slice(0, 40);
    const allowedCats: string[] = key.allowed_category_ids || [];


    if (action === "ping") {
      const { data: settings } = await supabase
        .from("site_settings")
        .select("site_title")
        .limit(1)
        .maybeSingle();
      return json({
        success: true,
        shop: { name: settings?.site_title ?? "Boutique" },
        key: {
          label: key.label,
          discount_percent: Number(key.discount_percent) || 0,
          scoped_categories: allowedCats.length,
        },
        payout_supported: true,
      });
    }

    // PAYOUT ADDRESSES — returns a fresh receiving address per available wallet
    // so the reselling shop can automatically pay this shop in crypto.
    if (action === "payout_addresses") {
      const addresses: Record<string, string> = {};
      for (const cur of ["btc", "ltc", "eth"] as const) {
        try {
          const addr = await deriveNextReceiveAddress(supabase, cur);
          if (addr) addresses[cur] = addr;
        } catch (e) {
          console.error(`[reseller-api] payout_addresses ${cur}`, (e as Error).message);
        }
      }
      if (Object.keys(addresses).length === 0) {
        return json({ error: "Aucun wallet crypto configuré chez le fournisseur" }, 400);
      }
      return json({ success: true, addresses, generated_at: new Date().toISOString() });
    }

    // NOTIFY SALE — the reselling shop declares a settled purchase so the
    // supplier can track its own reseller sales / incoming crypto payments.
    if (action === "notify_sale") {
      const amount = Number(body?.amount_eur);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
        return json({ error: "Montant invalide" }, 400);
      }
      const cur = cleanRef(body?.currency, 8)?.toLowerCase() ?? null;

      // Les lignes de commande sont reconstruites champ par champ : aucune
      // structure arbitraire venue d'une autre boutique n'est stockée telle quelle.
      const items = Array.isArray(body?.items)
        ? body.items.slice(0, 100).map((it: any) => ({
            product_name: cleanText(it?.product_name, 200) || "Produit",
            variant_label: cleanText(it?.variant_label, 120),
            quantity: Math.max(1, Math.min(10_000, Math.round(Number(it?.quantity) || 1))),
            price: Number.isFinite(Number(it?.price))
              ? Math.round(Math.max(0, Math.min(1_000_000, Number(it.price))) * 100) / 100
              : 0,
          }))
        : [];

      // Infos de livraison transmises par la boutique revendeuse (mode postal).
      // Uniquement des paires label/valeur : aucune donnée de compte client.
      const shipping = Array.isArray(body?.shipping_info)
        ? body.shipping_info
            .slice(0, 30)
            .map((f: any) => ({
              label: cleanText(f?.label, 80) || "Champ",
              value: cleanText(f?.value, 400) || "",
            }))
            .filter((f: any) => f.value)
        : null;

      const row: Record<string, unknown> = {
        api_key_id: key.id,
        api_key_label: key.label,
        remote_order_ref: cleanRef(body?.remote_order_ref, 120),
        buyer_shop: cleanText(body?.buyer_shop, 120),
        amount_eur: Math.round(amount * 100) / 100,
        currency: cur && ["btc", "ltc", "eth"].includes(cur) ? cur : null,
        crypto_amount: Number.isFinite(Number(body?.crypto_amount)) ? Number(body.crypto_amount) : null,
        destination_address: cleanRef(body?.destination_address, 120),
        txid: cleanRef(body?.txid, 200),
        items,
        status: cleanStatus(body?.status, 24) || "received",
      };
      if (shipping) row.shipping_info = shipping;
      const fulfillment = cleanStatus(body?.fulfillment_status, 32);
      if (fulfillment) row.fulfillment_status = fulfillment;

      // Rappel automatique : la boutique revendeuse fournit une URL + un secret
      // pour recevoir le suivi de colis dès qu'il est publié ou modifié.
      // L'URL est strictement validée (HTTPS public uniquement, anti-SSRF) car
      // c'est ce serveur qui l'appellera plus tard.
      const cbSecret = cleanRef(body?.callback_secret, 200);
      if (body?.callback_url && cbSecret && cbSecret.length >= 16) {
        const cb = await checkOutboundUrl(body.callback_url, { maxLength: 300 });
        if (!cb.ok) {
          return json({ error: `URL de rappel refusée : ${cb.reason}` }, 400);
        }
        row.callback_url = cb.url;
        row.callback_secret = cbSecret;
      }




      // Idempotent : une même commande distante ne crée qu'une seule vente.
      if (row.remote_order_ref) {
        const { data: existing } = await supabase
          .from("reseller_sales")
          .select("id")
          .eq("api_key_id", key.id)
          .eq("remote_order_ref", row.remote_order_ref)
          .maybeSingle();
        if (existing) {
          const { error: upErr } = await supabase
            .from("reseller_sales")
            .update(row)
            .eq("id", existing.id);
          if (upErr) {
            console.error("[reseller-api] notify_sale update", upErr.message);
            return json({ error: "Enregistrement impossible" }, 500);
          }
          return json({ success: true });
        }
      }

      const { error } = await supabase.from("reseller_sales").insert(row);
      if (error) {
        console.error("[reseller-api] notify_sale", error.message);
        return json({ error: "Enregistrement impossible" }, 500);
      }
      return json({ success: true });

    }

    // ORDER UPDATE — la boutique revendeuse informe le fournisseur de l'état
    // final de la commande (livrée / annulée) afin de verrouiller le suivi.
    if (action === "order_update") {
      const ref = cleanRef(body?.remote_order_ref, 120);
      if (!ref) return json({ error: "Référence de commande requise" }, 400);
      const fulfillment = cleanStatus(body?.fulfillment_status, 32);
      if (!fulfillment) return json({ error: "Statut requis" }, 400);
      const { error } = await supabase
        .from("reseller_sales")
        .update({ fulfillment_status: fulfillment, updated_at: new Date().toISOString() })
        .eq("api_key_id", key.id)
        .eq("remote_order_ref", ref);
      if (error) return json({ error: "Mise à jour impossible" }, 500);
      return json({ success: true });
    }


    // ORDER STATUS — la boutique revendeuse récupère le suivi de colis et le
    // message de détails saisis par le fournisseur sur cette vente.
    if (action === "order_status") {
      const ref = cleanRef(body?.remote_order_ref, 120);
      if (!ref) return json({ error: "Référence de commande requise" }, 400);

      const { data: sale } = await supabase
        .from("reseller_sales")
        .select("fulfillment_status, tracking_number, tracking_message, tracking_sent_at, status, updated_at")
        .eq("api_key_id", key.id)
        .eq("remote_order_ref", ref)
        .maybeSingle();
      if (!sale) return json({ error: "Commande inconnue chez le fournisseur" }, 404);
      return json({
        success: true,
        fulfillment_status: sale.fulfillment_status ?? null,
        tracking_number: sale.tracking_number ?? null,
        tracking_message: sale.tracking_message ?? null,
        tracking_sent_at: sale.tracking_sent_at ?? null,
        status: sale.status ?? null,
        updated_at: sale.updated_at ?? null,
      });
    }

    if (action === "catalog") {
      const discount = Math.max(0, Math.min(95, Number(key.discount_percent) || 0));
      const factor = 1 - discount / 100;

      const [catsData, subsData, prodsData, pcData, psData] = await Promise.all([
        fetchAll((f, t) =>
          supabase
            .from("categories")
            .select("id, name, sort_order, image_url, icon, reseller_hidden")
            .order("sort_order")
            .range(f, t),
        ),
        fetchAll((f, t) =>
          supabase.from("subcategories").select("id, name, category_id, sort_order").order("sort_order").range(f, t),
        ),
        fetchAll((f, t) =>
          supabase
            .from("products")
            .select(
              "id, name, description, price, image_url, image_urls, video_urls, product_type, is_active, sort_order, category_id, subcategory_id, created_at",
            )
            .order("sort_order")
            .range(f, t),
        ),
        fetchAll((f, t) =>
          supabase.from("product_categories").select("product_id, category_id").order("product_id").range(f, t),
        ),
        fetchAll((f, t) =>
          supabase.from("product_subcategories").select("product_id, subcategory_id").order("product_id").range(f, t),
        ),
      ]);
      // Menus masqués pour l'API revendeur : ni exposés, ni commandables.
      const hiddenCatIds = new Set(
        (catsData as any[]).filter((c: any) => c.reseller_hidden).map((c: any) => c.id),
      );
      const catsRes = { data: (catsData as any[]).filter((c: any) => !hiddenCatIds.has(c.id)) };
      const subsRes = { data: subsData };

      const catOf = new Map<string, string[]>();
      for (const r of pcData) {
        const arr = catOf.get(r.product_id) || [];
        arr.push(r.category_id);
        catOf.set(r.product_id, arr);
      }
      const subOf = new Map<string, string[]>();
      for (const r of psData) {
        const arr = subOf.get(r.product_id) || [];
        arr.push(r.subcategory_id);
        subOf.set(r.product_id, arr);
      }

      // Seuls les produits réellement revendables à distance sont exposés :
      // il faut au moins un mode "ENVOIE POSTAL" ou "SERVICES".
      // Les produits purement MEET-UP / LIVRAISON / VITRINE sont exclus,
      // ainsi que tout produit non visible publiquement (inactif).
      const isResellable = (raw: unknown) => {
        const parts = String(raw || "")
          .toUpperCase()
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        return parts.some((t) => t === "SERVICES" || t.includes("POSTAL"));
      };

      let products = prodsData.filter(
        (p: any) => p.is_active !== false && isResellable(p.product_type),
      );
      if (hiddenCatIds.size > 0) {
        products = products.filter((p: any) => {
          const cats = catOf.get(p.id) || (p.category_id ? [p.category_id] : []);
          return cats.length === 0 || !cats.some((c: string) => hiddenCatIds.has(c));
        });
      }
      if (allowedCats.length > 0) {
        products = products.filter((p: any) => {
          const cats = catOf.get(p.id) || (p.category_id ? [p.category_id] : []);
          return cats.some((c) => allowedCats.includes(c));
        });
      }

      const productIds = products.map((p: any) => p.id);
      const [groupsRes, variantsRes] = await Promise.all([
        productIds.length
          ? fetchAll((f, t) =>
              supabase
                .from("product_variant_groups")
                .select("id, product_id, name, sort_order")
                .in("product_id", productIds)
                .order("id")
                .range(f, t),
            ).then((data) => ({ data }))
          : Promise.resolve({ data: [] as any[] }),
        productIds.length
          ? fetchAll((f, t) =>
              supabase
                .from("product_variants")
                .select("id, product_id, group_id, label, price, promo_price, sort_order")
                .in("product_id", productIds)
                .order("id")
                .range(f, t),
            ).then((data) => ({ data }))
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const variantsOf = new Map<string, any[]>();
      for (const v of (variantsRes as any).data || []) {
        const arr = variantsOf.get(v.product_id) || [];
        arr.push(v);
        variantsOf.set(v.product_id, arr);
      }

      const groupsOf = new Map<string, any[]>();
      for (const g of (groupsRes as any).data || []) {
        const arr = groupsOf.get(g.product_id) || [];
        arr.push(g);
        groupsOf.set(g.product_id, arr);
      }

      const outCats = await Promise.all(
        (catsRes.data || [])
          .filter((c: any) => allowedCats.length === 0 || allowedCats.includes(c.id))
          .map(async (c: any) => ({
            id: c.id,
            name: await decryptAES(c.name),
            sort_order: c.sort_order,
            image_url: c.image_url ?? null,
            icon: c.icon ?? null,
          })),
      );
      const allowedCatIds = new Set(outCats.map((c) => c.id));

      const outSubs = await Promise.all(
        (subsRes.data || [])
          .filter((s: any) => allowedCatIds.has(s.category_id))
          .map(async (s: any) => ({
            id: s.id,
            name: await decryptAES(s.name),
            category_id: s.category_id,
            sort_order: s.sort_order,
          })),
      );

      const outProducts = await Promise.all(
        products.map(async (p: any) => {
          const groups = (groupsOf.get(p.id) || []).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
          const vars = (variantsOf.get(p.id) || []).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
          return {
            id: p.id,
            name: await decryptAES(p.name),
            description: p.description ? await decryptAES(p.description) : null,
            public_price: Number(p.price) || 0,
            reseller_price: round2((Number(p.price) || 0) * factor),
            image_url: p.image_url,
            image_urls: p.image_urls || [],
            video_urls: p.video_urls || [],
            product_type: p.product_type,
            created_at: p.created_at ?? null,
            category_ids: catOf.get(p.id) || (p.category_id ? [p.category_id] : []),
            subcategory_ids: subOf.get(p.id) || (p.subcategory_id ? [p.subcategory_id] : []),
            variant_groups: groups.map((g: any) => ({
              name: g.name,
              variants: vars
                .filter((v: any) => v.group_id === g.id)
                .map((v: any) => ({
                  label: v.label,
                  public_price: Number(v.price) || 0,
                  reseller_price: round2((Number(v.price) || 0) * factor),
                  promo_price: v.promo_price != null ? round2(Number(v.promo_price) * factor) : null,
                })),
            })),
            variants: vars
              .filter((v: any) => !v.group_id)
              .map((v: any) => ({
                label: v.label,
                public_price: Number(v.price) || 0,
                reseller_price: round2((Number(v.price) || 0) * factor),
                promo_price: v.promo_price != null ? round2(Number(v.promo_price) * factor) : null,
              })),
          };
        }),
      );

      return json({
        success: true,
        discount_percent: discount,
        categories: outCats,
        subcategories: outSubs,
        products: outProducts,
      });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e: any) {
    console.error("[reseller-api]", e);
    return json({ error: e?.message || "Erreur interne" }, 500);
  }
});
