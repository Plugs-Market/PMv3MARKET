/**
 * Portage de l'edge function `admin-bitrefill` vers TanStack Start.
 * Réservé aux administrateurs.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { encryptAES } from "@/lib/crypto/aes.server";
import { getApiToken } from "@/lib/server/api-credentials.server";

const BITREFILL_BASE = "https://api.bitrefill.com/v2";
const db = () => supabaseAdmin as any;

function b64(s: string) {
  return typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64");
}

async function authHeaders(): Promise<Record<string, string> | null> {
  const key = await getApiToken("bitrefill");
  if (!key) return null;
  if (key.includes(":") && !key.startsWith("sk_")) return { Authorization: "Basic " + b64(key) };
  return { Authorization: `Bearer ${key}` };
}

async function brFetch(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: any }> {
  const h = await authHeaders();
  if (!h) return { ok: false, status: 401, body: { error: "BITREFILL_API_KEY non configurée" } };
  const res = await fetch(`${BITREFILL_BASE}${path}`, {
    ...init,
    headers: { ...h, "Content-Type": "application/json", ...((init.headers as any) || {}) },
  });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

let _accountCurrency: string | null = null;
async function getAccountCurrency(): Promise<string> {
  if (_accountCurrency) return _accountCurrency;
  const r = await brFetch("/accounts/balance");
  _accountCurrency = (r.body?.data?.currency || r.body?.currency || "BTC").toString().toUpperCase();
  return _accountCurrency!;
}

const _rateCache: Record<string, { rate: number; at: number }> = {};
async function getEurRate(from: string): Promise<number> {
  const key = from.toUpperCase();
  if (key === "EUR") return 1;
  const cached = _rateCache[key];
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.rate;
  let rate = 0;
  try {
    if (key === "BTC") {
      const j = await (await fetch("https://api.coinbase.com/v2/prices/BTC-EUR/spot")).json();
      rate = Number(j?.data?.amount || 0);
    } else {
      const j = await (
        await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(key)}&to=EUR`)
      ).json();
      rate = Number(j?.rates?.EUR || 0);
    }
  } catch (e) {
    console.error("[bitrefill] rate fetch failed", key, e);
  }
  if (!rate || !isFinite(rate)) {
    const fallback: Record<string, number> = { BTC: 90000, USD: 0.92, GBP: 1.17 };
    rate = fallback[key] || 1;
  }
  _rateCache[key] = { rate, at: Date.now() };
  return rate;
}

async function convertToEur(amount: number, accountCurrency: string): Promise<number> {
  const cur = (accountCurrency || "BTC").toUpperCase();
  if (!amount || !isFinite(amount)) return 0;
  if (cur === "EUR") return amount;
  const rate = await getEurRate(cur);
  if (cur === "BTC") return Math.round((amount / 1e8) * rate * 100) / 100;
  return Math.round(amount * rate * 100) / 100;
}

function bitrefillImageUrl(raw: any): string | null {
  if (!raw || typeof raw !== "string") return null;
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  if (raw.startsWith("//")) return "https:" + raw;
  const slug = raw.replace(/^\/+/, "").replace(/\.(png|jpg|jpeg|webp)$/i, "");
  return `https://www.bitrefill.com/content/cn/q_auto,f_auto,c_thumb,h_320,w_320/v1/${slug}.png`;
}

function enrichImages(p: any) {
  if (!p) return p;
  const url = bitrefillImageUrl(p.image) || bitrefillImageUrl(p.images?.[0]);
  if (url) {
    p.image = url;
    p.image_url = url;
    p.images = [url, ...(Array.isArray(p.images) ? p.images.slice(1) : [])];
  }
  return p;
}

type Priced = { pkg: any; baseEur: number; finalEur: number; label: string };

async function pricePackages(pkgs: any[], product: any, markup: number): Promise<Priced[]> {
  const accountCur = await getAccountCurrency();
  const priced: Priced[] = [];
  for (const p of pkgs) {
    const baseEur = await convertToEur(Number(p.price ?? 0), accountCur);
    const finalEur = Math.round(baseEur * (1 + markup / 100) * 100) / 100;
    const label =
      `${p.value ?? ""}${p.currency ? " " + p.currency : product?.currency ? " " + product.currency : ""}`.trim() ||
      String(p.id);
    priced.push({ pkg: p, baseEur, finalEur, label });
  }
  priced.sort((a, b) => a.finalEur - b.finalEur);
  return priced;
}

export async function handleAdminBitrefill(body: Record<string, any>): Promise<any> {
  try {
    await requireAdmin(body?.session_token);
  } catch {
    return { error: "Accès refusé" };
  }

  try {
    const action = String(body?.action || "");
    const supabase = db();

    if (action === "ping") {
      const configured = !!(await getApiToken("bitrefill"));
      if (!configured) return { success: true, configured: false };
      const ping = await brFetch("/ping");
      if (!ping.ok)
        return { success: true, configured: true, connected: false, error: ping.body?.error || `HTTP ${ping.status}` };
      const bal = await brFetch("/accounts/balance");
      return { success: true, configured: true, connected: true, balance: bal.ok ? bal.body?.data ?? null : null };
    }

    if (action === "search") {
      const q = String(body.q || "").trim();
      const country = String(body.country || "").trim();
      const limit = Math.min(Number(body.limit) || 30, 60);
      const skip = Math.max(0, Number(body.skip) || 0);
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (country) params.set("country", country);
      params.set("limit", String(limit));
      if (skip > 0) params.set("skip", String(skip));
      const r = await brFetch(`/products/search?${params.toString()}`);
      if (!r.ok) return { error: r.body?.error || `Bitrefill ${r.status}` };
      const list = r.body?.data ?? r.body ?? [];
      const arr = Array.isArray(list) ? list : [];
      arr.forEach(enrichImages);
      return { success: true, products: arr, skip, limit };
    }

    if (action === "product_detail") {
      const id = String(body.id || "").trim();
      if (!id) return { error: "id requis" };
      const r = await brFetch(`/products/${encodeURIComponent(id)}`);
      if (!r.ok) return { error: r.body?.error || `Bitrefill ${r.status}` };
      const product = enrichImages(r.body?.data ?? r.body);
      if (product?.packages?.length) {
        const accountCur = await getAccountCurrency();
        for (const p of product.packages) p.price_eur = await convertToEur(Number(p.price ?? 0), accountCur);
        product._account_currency = accountCur;
      }
      return { success: true, product };
    }

    if (action === "import_product") {
      const productId = String(body.product_id || "").trim();
      let packageIds: string[] = Array.isArray(body.package_ids)
        ? body.package_ids.map((x: any) => String(x))
        : body.package_id
          ? [String(body.package_id)]
          : [];
      packageIds = Array.from(new Set(packageIds.filter(Boolean)));
      const categoryId = body.category_id ?? null;
      const subcategoryId = body.subcategory_id ?? null;
      const markupPercent = Number(body.markup_percent) || 0;
      if (!productId || packageIds.length === 0) return { error: "product_id et au moins un package requis" };

      const r = await brFetch(`/products/${encodeURIComponent(productId)}`);
      if (!r.ok) return { error: r.body?.error || `Bitrefill ${r.status}` };
      const product = enrichImages(r.body?.data ?? r.body);
      const pkgs = (product?.packages || []).filter(
        (p: any) => packageIds.includes(String(p.id)) || packageIds.includes(String(p.value)),
      );
      if (pkgs.length === 0) return { error: "Packages introuvables" };

      const priced = await pricePackages(pkgs, product, markupPercent);
      const primary = priced[0];
      const productName = product.name;
      const description = String(
        product.description || product.redemption?.instructions || product.disclaimer || "",
      ).slice(0, 4000);
      const encName = await encryptAES(productName);
      const encDesc = description ? await encryptAES(description) : null;
      const image = product.image || product.images?.[0] || null;

      const { data: maxOrder } = await supabase
        .from("products")
        .select("sort_order")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();

      const variantPackages: Record<string, string> = {};
      for (const it of priced) variantPackages[it.label] = String(it.pkg.id ?? it.pkg.value);

      const { data: newProd, error } = await supabase
        .from("products")
        .insert({
          name: encName,
          description: encDesc,
          price: primary.finalEur,
          image_url: image,
          image_urls: image ? [image] : [],
          image_group_ids: image ? [""] : [],
          video_urls: [],
          video_group_ids: [],
          product_type: "DIGITAL",
          is_pinned: false,
          stats_public: false,
          sort_order: (maxOrder?.sort_order ?? 0) + 1,
          bitrefill_product_id: productId,
          bitrefill_package_id: String(primary.pkg.id ?? primary.pkg.value),
          bitrefill_currency: primary.pkg.currency || product.currency || null,
          bitrefill_country: product.country_code || product.country || null,
          bitrefill_meta: {
            name: productName,
            value: primary.pkg.value,
            base_price_eur: primary.baseEur,
            markup_percent: markupPercent,
            redemption_methods: product.redemption_methods || null,
            country: product.country || product.country_code || null,
            variant_packages: variantPackages,
            snapshot_at: new Date().toISOString(),
          },
        })
        .select("id")
        .single();
      if (error) return { error: error.message };

      if (priced.length > 1) {
        const { data: group, error: gErr } = await supabase
          .from("product_variant_groups")
          .insert({ product_id: newProd.id, name: "Montant", sort_order: 0 })
          .select("id")
          .single();
        if (gErr) return { error: gErr.message };
        const { error: vErr } = await supabase.from("product_variants").insert(
          priced.map((it, idx) => ({
            product_id: newProd.id,
            group_id: group.id,
            label: it.label,
            price: it.finalEur,
            sort_order: idx,
          })),
        );
        if (vErr) return { error: vErr.message };
      }

      if (categoryId) await supabase.from("product_categories").insert({ product_id: newProd.id, category_id: categoryId });
      if (subcategoryId)
        await supabase.from("product_subcategories").insert({ product_id: newProd.id, subcategory_id: subcategoryId });

      return { success: true, id: newProd.id, name: productName, variants: priced.length, price_from: primary.finalEur };
    }

    if (action === "list_imported") {
      const { data, error } = await supabase
        .from("products")
        .select(
          "id, price, image_url, bitrefill_product_id, bitrefill_package_id, bitrefill_currency, bitrefill_country, bitrefill_meta, created_at",
        )
        .not("bitrefill_product_id", "is", null)
        .order("created_at", { ascending: false });
      if (error) return { error: error.message };
      return { success: true, products: data || [] };
    }

    if (action === "sync_product") {
      const id = body.id;
      if (!id) return { error: "id requis" };
      const { data: prod, error: pErr } = await supabase
        .from("products")
        .select("id, bitrefill_product_id, bitrefill_package_id, bitrefill_meta")
        .eq("id", id)
        .maybeSingle();
      if (pErr || !prod?.bitrefill_product_id) return { error: "Produit Bitrefill introuvable" };

      const r = await brFetch(`/products/${encodeURIComponent(prod.bitrefill_product_id)}`);
      if (!r.ok) return { error: r.body?.error || `Bitrefill ${r.status}` };
      const remote = r.body?.data ?? r.body;
      const remotePkgs: any[] = remote?.packages || [];
      const findPkg = (pkgId: string) =>
        remotePkgs.find((p: any) => String(p.id) === String(pkgId) || String(p.value) === String(pkgId));

      const accountCur = await getAccountCurrency();
      const meta: any = prod.bitrefill_meta || {};
      const markup = Number(meta.markup_percent || 0);
      const variantPackages: Record<string, string> = meta.variant_packages || {};

      const { data: variants } = await supabase.from("product_variants").select("id, label").eq("product_id", id);
      const updatedVariants: { label: string; price: number }[] = [];
      for (const v of variants || []) {
        const pkgId = variantPackages[v.label];
        const pkg = pkgId ? findPkg(pkgId) : null;
        if (!pkg) continue;
        const baseEur = await convertToEur(Number(pkg.price ?? 0), accountCur);
        const finalEur = Math.round(baseEur * (1 + markup / 100) * 100) / 100;
        await supabase.from("product_variants").update({ price: finalEur }).eq("id", v.id);
        updatedVariants.push({ label: v.label, price: finalEur });
      }

      const primaryPkg = findPkg(prod.bitrefill_package_id || "") || remotePkgs[0];
      if (!primaryPkg) return { error: "Package introuvable côté Bitrefill" };
      const priceEur = await convertToEur(Number(primaryPkg.price ?? 0), accountCur);
      let finalPrice = Math.round(priceEur * (1 + markup / 100) * 100) / 100;
      if (updatedVariants.length > 0) finalPrice = Math.min(...updatedVariants.map((v) => v.price));

      await supabase
        .from("products")
        .update({
          price: finalPrice,
          bitrefill_meta: { ...meta, base_price_eur: priceEur, snapshot_at: new Date().toISOString() },
        })
        .eq("id", id);
      return { success: true, price: finalPrice, variants_updated: updatedVariants.length };
    }

    if (action === "update_variants") {
      const id = body.id;
      let packageIds: string[] = Array.isArray(body.package_ids) ? body.package_ids.map((x: any) => String(x)) : [];
      packageIds = Array.from(new Set(packageIds.filter(Boolean)));
      const markupOverride =
        body.markup_percent !== undefined && body.markup_percent !== null ? Number(body.markup_percent) : null;
      if (!id || packageIds.length === 0) return { error: "id et au moins un package requis" };

      const { data: prod, error: pErr } = await supabase
        .from("products")
        .select("id, bitrefill_product_id, bitrefill_meta")
        .eq("id", id)
        .maybeSingle();
      if (pErr || !prod?.bitrefill_product_id) return { error: "Produit Bitrefill introuvable" };

      const r = await brFetch(`/products/${encodeURIComponent(prod.bitrefill_product_id)}`);
      if (!r.ok) return { error: r.body?.error || `Bitrefill ${r.status}` };
      const product = enrichImages(r.body?.data ?? r.body);
      const pkgs = (product?.packages || []).filter(
        (p: any) => packageIds.includes(String(p.id)) || packageIds.includes(String(p.value)),
      );
      if (pkgs.length === 0) return { error: "Packages introuvables" };

      const meta: any = prod.bitrefill_meta || {};
      const markup = markupOverride !== null ? markupOverride : Number(meta.markup_percent || 0);
      const priced = await pricePackages(pkgs, product, markup);

      const variantPackages: Record<string, string> = {};
      for (const it of priced) variantPackages[it.label] = String(it.pkg.id ?? it.pkg.value);

      await supabase.from("product_variants").delete().eq("product_id", id);
      await supabase.from("product_variant_groups").delete().eq("product_id", id);

      if (priced.length > 1) {
        const { data: group, error: gErr } = await supabase
          .from("product_variant_groups")
          .insert({ product_id: id, name: "Montant", sort_order: 0 })
          .select("id")
          .single();
        if (gErr) return { error: gErr.message };
        const { error: vErr } = await supabase.from("product_variants").insert(
          priced.map((it, idx) => ({
            product_id: id,
            group_id: group.id,
            label: it.label,
            price: it.finalEur,
            sort_order: idx,
          })),
        );
        if (vErr) return { error: vErr.message };
      }

      const primary = priced[0];
      await supabase
        .from("products")
        .update({
          price: primary.finalEur,
          bitrefill_package_id: String(primary.pkg.id ?? primary.pkg.value),
          bitrefill_currency: primary.pkg.currency || product.currency || null,
          bitrefill_meta: {
            ...meta,
            value: primary.pkg.value,
            base_price_eur: primary.baseEur,
            markup_percent: markup,
            variant_packages: variantPackages,
            snapshot_at: new Date().toISOString(),
          },
        })
        .eq("id", id);

      return { success: true, variants: priced.length, price_from: primary.finalEur };
    }

    if (action === "unlink_product") {
      const id = body.id;
      if (!id) return { error: "id requis" };
      await supabase
        .from("products")
        .update({
          bitrefill_product_id: null,
          bitrefill_package_id: null,
          bitrefill_currency: null,
          bitrefill_country: null,
          bitrefill_meta: null,
        })
        .eq("id", id);
      return { success: true };
    }

    if (action === "fulfill_order") {
      const orderId = body.order_id;
      if (!orderId) return { error: "order_id requis" };
      const url = process.env["SUPABASE_URL"]!;
      const key = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
      const res = await fetch(`${url}/functions/v1/bitrefill-fulfill`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ order_id: orderId, repost_delivered: body.repost_delivered === true }),
      });
      return await res.json().catch(() => ({}));
    }

    return { error: "Action inconnue" };
  } catch (e: any) {
    console.error("[admin-bitrefill] error:", e);
    return { error: e?.message || "Erreur serveur" };
  }
}
