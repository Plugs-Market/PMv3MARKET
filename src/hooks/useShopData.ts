import { useState, useEffect, useCallback, useRef } from "react";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { fetchPublicShopData } from "@/lib/shop/shop-public.functions";

export interface DBCategory {
  id: string;
  name: string;
  sort_order: number;
  icon: string | null;
  description: string | null;
  image_url: string | null;
  subcategories: DBSubcategory[];
  shipping_method_ids: string[];
}

export interface DBSubcategory {
  id: string;
  category_id: string;
  name: string;
  sort_order: number;
}

export interface DBFarm {
  id: string;
  name: string;
  sort_order: number;
}

export interface DBProductVariant {
  id?: string;
  group_id?: string | null;
  label: string;
  price: number;
  promo_price?: number | null;
  sort_order: number;
  stock_unit?: string | null;
  stock_deduction?: number | null;
  kinguin_product_id?: number | null;
  kinguin_margin_percent?: number | null;
  kinguin_meta?: any;
}

export interface DBProductVariantGroup {
  id: string;
  name: string;
  sort_order: number;
  stock_unit?: "unit" | "g" | null;
}

export interface DBProduct {
  id: string;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  image_urls: string[];
  image_group_ids: string[];
  video_url: string | null;
  video_urls: string[];
  video_group_ids: string[];
  category_ids: string[];
  subcategory_ids: string[];
  sort_order: number;
  product_type: string;
  is_pinned: boolean;
  stats_public: boolean;
  
  is_active: boolean;
  referral_cashback_enabled: boolean;
  referral_cashback_percent: number;
  stock_unit: string;
  stock_tracking_enabled: boolean;
  stocks: { total: number; byGroup: Record<string, number> };
  created_at: string;
  variants: DBProductVariant[];
  variant_groups: DBProductVariantGroup[];
}

export const PRODUCT_TYPES = ["MEET-UP", "LIVRAISON", "ENVOIE POSTAL", "SERVICES", "KEYS", "VITRINE"] as const;
// Types qui se comportent comme MEET-UP (vérification d'identité, contact direct, exclusion mutuelle avec POSTAL)
export const MEETUP_LIKE_TYPES = ["MEET-UP", "LIVRAISON"] as const;
export const isMeetupLike = (t: string | null | undefined) => t === "MEET-UP" || t === "LIVRAISON";

const CACHE_KEY = "shop_data_cache_v2";
const LEGACY_CACHE_KEY = "shop_data_cache";
const CACHE_UPDATED_EVENT = "shop-data-cache-updated";
const CACHE_TTL = 5 * 60 * 1000;

type ShopDataPayload = { categories: DBCategory[]; farms: DBFarm[]; products: DBProduct[] };

let memoryData: CachedData | null = null;
let memoryFresh = false;
let freshFetchPromise: Promise<CachedData | null> | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) listener();
}

export interface CachedData {
  categories: DBCategory[];
  farms: DBFarm[];
  products: DBProduct[];
  timestamp: number;
}

function sortShopData(data: CachedData): CachedData {
  return {
    ...data,
    categories: [...(data.categories || [])]
      .map((category) => ({
        ...category,
        subcategories: [...(category.subcategories || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
        shipping_method_ids: category.shipping_method_ids || [],
      }))
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    farms: [...(data.farms || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    products: [...(data.products || [])].map((product) => ({
      ...product,
      variants: [...(product.variants || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
      variant_groups: [...(product.variant_groups || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    })),
  };
}

// Lecture synchrone du cache : localStorage (persistant entre sessions) puis
// sessionStorage (ancien emplacement) en fallback.
function readCacheRaw(): CachedData | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY) ?? sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed: CachedData = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.categories)) return null;
    return sortShopData(parsed);
  } catch {
    return null;
  }
}

function writeCache(data: CachedData) {
  const normalized = sortShopData(data);
  memoryData = normalized;
  const payload = JSON.stringify(normalized);
  try {
    localStorage.setItem(CACHE_KEY, payload);
    localStorage.removeItem(LEGACY_CACHE_KEY);
  } catch {
    try { sessionStorage.setItem(CACHE_KEY, payload); } catch { /* quota exceeded, ignore */ }
  }
  try { window.dispatchEvent(new Event(CACHE_UPDATED_EVENT)); } catch { /* ignore */ }
  notifyListeners();
}

function readCache(): CachedData | null {
  const parsed = readCacheRaw();
  if (!parsed) return null;
  if (Date.now() - parsed.timestamp > CACHE_TTL) return null;
  return parsed;
}

export function updateShopDataCache(updater: (current: CachedData) => CachedData | null | undefined) {
  const current = memoryData ?? readCacheRaw();
  if (!current) return;
  const next = updater(current);
  if (!next) return;
  writeCache({ ...next, timestamp: Date.now() });
}


function transformData(data: any): ShopDataPayload {
  const subsMap = new Map<string, DBSubcategory[]>();
  for (const s of data.subcategories || []) {
    const arr = subsMap.get(s.category_id) || [];
    arr.push({ id: s.id, category_id: s.category_id, name: s.name, sort_order: s.sort_order });
    subsMap.set(s.category_id, arr);
  }

  for (const arr of subsMap.values()) {
    arr.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }

  const categories: DBCategory[] = (data.categories || []).map((c: any) => ({
    id: c.id,
    name: c.name,
    sort_order: c.sort_order ?? 0,
    icon: c.icon || null,
    description: c.description || null,
    image_url: c.image_url || null,
    subcategories: subsMap.get(c.id) || [],
    shipping_method_ids: c.shipping_method_ids || [],
  })).sort((a: DBCategory, b: DBCategory) => (a.sort_order ?? 0) - (b.sort_order ?? 0));


  const farms: DBFarm[] = (data.farms || []).map((f: any) => ({ id: f.id, name: f.name, sort_order: f.sort_order }));

  const products: DBProduct[] = (data.products || []).map((p: any) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    price: Number(p.price),
    image_url: p.image_url,
    image_urls: Array.isArray(p.image_urls) && p.image_urls.length > 0
      ? p.image_urls
      : (p.image_url ? [p.image_url] : []),
    image_group_ids: Array.isArray(p.image_group_ids) ? p.image_group_ids : [],
    video_url: p.video_url || null,
    video_urls: p.video_urls || (p.video_url ? [p.video_url] : []),
    video_group_ids: Array.isArray(p.video_group_ids) ? p.video_group_ids : [],
    category_ids: p.category_ids || [],
    subcategory_ids: p.subcategory_ids || [],
    sort_order: p.sort_order,
    product_type: p.product_type || "MEET-UP",
    is_pinned: !!p.is_pinned,
    stats_public: !!p.stats_public,
    
    is_active: p.is_active !== false,
    referral_cashback_enabled: !!p.referral_cashback_enabled,
    referral_cashback_percent: Number(p.referral_cashback_percent ?? 0),
    stock_unit: p.stock_unit === "g" ? "g" : "unit",
    stock_tracking_enabled: !!p.stock_tracking_enabled,
    stocks: p.stocks && typeof p.stocks === "object"
      ? { total: Number(p.stocks.total) || 0, byGroup: p.stocks.byGroup || {} }
      : { total: 0, byGroup: {} },
    created_at: p.created_at || "",
    variants: (p.variants || []).map((v: any) => ({
      id: v.id,
      group_id: v.group_id || null,
      label: v.label,
      price: Number(v.price),
      promo_price: v.promo_price !== null && v.promo_price !== undefined ? Number(v.promo_price) : null,
      sort_order: v.sort_order,
      stock_unit: v.stock_unit === "g" ? "g" : (v.stock_unit === "unit" ? "unit" : null),
      stock_deduction: v.stock_deduction !== null && v.stock_deduction !== undefined ? Number(v.stock_deduction) : null,
      kinguin_product_id: v.kinguin_product_id ?? null,
      kinguin_margin_percent: v.kinguin_margin_percent ?? null,
      kinguin_meta: v.kinguin_meta ?? null,
    })),
    variant_groups: (p.variant_groups || []).map((g: any) => ({
      id: g.id,
      name: g.name || "",
      sort_order: g.sort_order,
      stock_unit: g.stock_unit === "g" ? "g" : (g.stock_unit === "unit" ? "unit" : null),
    })),
  }));

  return { categories, farms, products };
}

async function fetchFreshShopData(): Promise<CachedData> {
  const data = await fetchPublicShopData();
  if (!data?.success) throw new Error("fetch failed");

  const transformed = transformData(data);
  const freshData = sortShopData({ ...transformed, timestamp: Date.now() });
  memoryFresh = true;
  writeCache(freshData);
  return freshData;
}

export function preloadShopData(force = false): Promise<CachedData | null> {
  if (!force && memoryFresh && memoryData) return Promise.resolve(memoryData);
  if (freshFetchPromise) return freshFetchPromise;

  freshFetchPromise = fetchFreshShopData()
    .catch((error) => {
      console.error("Shop data preload error:", error);
      const fallback = readCacheRaw();
      if (fallback) {
        memoryData = fallback;
        memoryFresh = false;
        notifyListeners();
        return fallback;
      }
      memoryData = null;
      memoryFresh = false;
      notifyListeners();
      return null;
    })
    .finally(() => {
      freshFetchPromise = null;
    });

  return freshFetchPromise;
}

/** Catalogue préparé par le serveur avec la page d'accueil (transmis au navigateur). */
export const SHOP_SSR_KEY = ["shop-ssr"] as const;
export const shopDataQuery = () =>
  queryOptions({
    queryKey: SHOP_SSR_KEY,
    queryFn: async (): Promise<CachedData> => {
      const data = await fetchPublicShopData();
      if (!data?.success) throw new Error("fetch failed");
      return sortShopData({ ...transformData(data), timestamp: Date.now() });
    },
    staleTime: 2 * 60_000,
  });

export function useShopData(opts: { allowStale?: boolean } = {}) {
  const qc = useQueryClient();
  const seeded = qc.getQueryData<CachedData>(SHOP_SSR_KEY);
  if (seeded && !memoryData && typeof window !== "undefined") {
    memoryData = seeded;
    memoryFresh = true;
  }
  // Hydratation uniquement depuis la mémoire validée par le backend : on évite
  // d'afficher un ancien ordre localStorage puis de déplacer les menus après SQL.
  const initial = useRef<CachedData | null>(memoryData ?? seeded ?? null).current;
  const [categories, setCategories] = useState<DBCategory[]>(initial?.categories ?? []);
  const [farms, setFarms] = useState<DBFarm[]>(initial?.farms ?? []);
  const [products, setProducts] = useState<DBProduct[]>(initial?.products ?? []);
  const [loading, setLoading] = useState(!(memoryFresh || seeded));
  const [fresh, setFresh] = useState(memoryFresh || !!seeded);
  const [error, setError] = useState(false);
  const fetchingRef = useRef(false);
  const pendingFreshFetchRef = useRef(false);

  const applyData = useCallback((d: { categories: DBCategory[]; farms: DBFarm[]; products: DBProduct[] }) => {
    setCategories(d.categories);
    setFarms(d.farms);
    setProducts(d.products);
  }, []);

  const fetchData = useCallback(async (skipCache = false) => {
    if (fetchingRef.current) {
      if (skipCache) pendingFreshFetchRef.current = true;
      return;
    }
    fetchingRef.current = true;

    if (!skipCache && memoryFresh && memoryData) {
      applyData(memoryData);
      setFresh(true);
      setLoading(false);
      fetchingRef.current = false;
      return;
    }

    setLoading(true);

    try {
      const next = await preloadShopData(skipCache);
      if (next) applyData(next);
      setError(!next);
      setFresh(memoryFresh);
    } catch (error) {
      console.error("Shop data fetch error:", error);
      if (memoryData) applyData(memoryData);
      else {
        setCategories([]);
        setFarms([]);
        setProducts([]);
      }
      setFresh(false);
      setError(!memoryData);
    } finally {
      setLoading(false);
      fetchingRef.current = false;
      if (pendingFreshFetchRef.current) {
        pendingFreshFetchRef.current = false;
        void fetchData(true);
      }
    }
  }, [applyData]);

  useEffect(() => {
    // Visiteur fidèle : cartes déjà enregistrées sur l'appareil affichées tout de suite.
    if (opts.allowStale && !memoryData) {
      const stale = readCacheRaw();
      if (stale) { setProducts(stale.products); setLoading(false); }
    }
    fetchData();
  }, [fetchData]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const syncFromCache = () => {
      if (memoryData) {
        applyData(memoryData);
        setFresh(memoryFresh);
        setLoading(false);
        return;
      }
      const cached = readCacheRaw();
      if (cached) {
        memoryData = cached;
        memoryFresh = false;
        applyData(cached);
        setFresh(false);
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === CACHE_KEY) syncFromCache();
    };
    listeners.add(syncFromCache);
    window.addEventListener(CACHE_UPDATED_EVENT, syncFromCache);
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(syncFromCache);
      window.removeEventListener(CACHE_UPDATED_EVENT, syncFromCache);
      window.removeEventListener("storage", onStorage);
    };
  }, [applyData]);

  const refetch = useCallback(() => {
    return fetchData(true);
  }, [fetchData]);


  return { categories, farms, products, loading, fresh, error, refetch };
}