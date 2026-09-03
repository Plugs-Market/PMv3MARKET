import { useState, useMemo, useRef, useCallback, useEffect } from "react";
import { DBProduct, DBCategory, DBProductVariant, PRODUCT_TYPES } from "@/hooks/useShopData";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2, Edit2, Package, ImageIcon, X, Copy, Video, Tag, GripVertical, Send, Loader2, Layers, Star, BarChart3, Eye, EyeOff, TrendingUp, ArrowLeft, ChevronUp, ChevronDown, Plug } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import TelegramPublishDialog from "@/components/TelegramPublishDialog";
import ProductStatsDialog from "@/components/ProductStatsDialog";
import FiltersPopup, { SortOption } from "@/components/FiltersPopup";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { compressImage } from "@/lib/imageCompression";
import { ensureBrowserPlayableVideo } from "@/lib/videoTranscode";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import { FolderOpen, Lock } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { scrollToPageTop } from "@/lib/scroll";
import { shopInvoke } from "@/lib/shop/shop-admin-client";
import { discordProductAutopostInvoke } from "@/lib/discord/discord-admin-client";
import { keysInvoke } from "@/lib/keys/keys-admin-client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { KeyRound } from "lucide-react";

type KeyPackVariantLite = { id: string; label: string; available: number };
type KeyPackLite = { id: string; title: string; is_active: boolean; variants: KeyPackVariantLite[] };

/** Clé de correspondance tolérante (casse/espaces) pour les liaisons de clés. */
const normalizeKeyLabel = (label: string | null | undefined) =>
  String(label ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Libellé complet vendu : « Type — Déclinaison » quand un type est défini. */
const composeVariantLabel = (groupName: string, label: string) => {
  const g = String(groupName || "").trim();
  const l = String(label || "").trim();
  return g ? `${g} — ${l}` : l;
};

/** Sélecteur de variante de clés affiché sous une déclinaison de prix. */
const KeyVariantSelect = ({
  label, value, variants, onChange, qty, onQtyChange,
}: {
  label: string;
  value: string;
  variants: KeyPackVariantLite[];
  onChange: (value: string) => void;
  qty: number;
  onQtyChange: (qty: number) => void;
}) => {
  const current = variants.find((v) => v.id === value);
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <KeyRound size={12} className="shrink-0 text-primary" />
      <Select value={value || "__none__"} onValueChange={(v: string) => onChange(v === "__none__" ? "" : v)}>
        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Variante de clés…" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">Aucune clé</SelectItem>
          {variants.map((v) => (
            <SelectItem key={v.id} value={v.id}>{v.label} — {v.available} dispo</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex shrink-0 items-center gap-1">
        <Input
          type="number"
          min={1}
          max={1000}
          inputMode="numeric"
          title="Nombre de clés à générer par unité achetée"
          className="h-8 w-14 text-center text-xs"
          value={qty}
          onChange={(e) => onQtyChange(Math.min(1000, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
        />
        <span className={`text-[10px] ${current ? (current.available > 0 ? "text-emerald-400" : "text-red-400") : "text-muted-foreground"}`}>
          {current ? `${current.available} clé(s)` : label ? "non liée" : ""}
        </span>
      </div>
    </div>
  );
};




interface Props {
  products: DBProduct[];
  categories: DBCategory[];
  onRefetch: () => void;
  onFormStateChange?: (state: null | { mode: "add" | "edit"; productName?: string }) => void;
}

interface VariantForm {
  label: string;
  price: string;
  promo_price: string;
  kinguin_product_id?: number | null;
  kinguin_margin_percent?: number | null;
}

interface VariantGroupForm {
  client_id: string;
  name: string;
  variants: VariantForm[];
}

interface ProductForm {
  name: string;
  description: string;
  price: string;
  image_url: string;
  image_urls: string[];
  image_group_ids: string[];   // parallel to image_urls (group client_id or "")
  video_urls: string[];
  video_group_ids: string[];   // parallel to video_urls (group client_id or "")
  product_type: string;
  category_ids: string[];
  subcategory_ids: string[];
  variants: VariantForm[];           // legacy ungrouped (rétrocompat)
  variant_groups: VariantGroupForm[]; // new grouped variants
  is_pinned: boolean;
  stats_public: boolean;
  
  is_active: boolean;
  referral_cashback_enabled: boolean;
  referral_cashback_percent: string;
}

const emptyForm: ProductForm = {
  name: "",
  description: "",
  price: "",
  image_url: "",
  image_urls: [],
  image_group_ids: [],
  video_urls: [],
  video_group_ids: [],
  product_type: "MEET-UP",
  category_ids: [],
  subcategory_ids: [],
  variants: [],
  variant_groups: [],
  is_pinned: false,
  stats_public: false,
  
  is_active: true,
  referral_cashback_enabled: false,
  referral_cashback_percent: "",
};

const newGid = () => `g_${Math.random().toString(36).slice(2, 10)}`;

const AdminProductsSection = ({ products, categories, onRefetch, onFormStateChange }: Props) => {
  const [showModal, setShowModal] = useState(false);
  const [editProduct, setEditProduct] = useState<DBProduct | null>(null);
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [uploading, setUploading] = useState(false);
  const [imageProgress, setImageProgress] = useState(0);
  const [imageCurrentName, setImageCurrentName] = useState<string>("");
  const [imageQueueTotal, setImageQueueTotal] = useState(0);
  const [imageQueueDone, setImageQueueDone] = useState(0);
  const imageXhrRef = useRef<XMLHttpRequest | null>(null);
  const imageCancelRef = useRef(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoCurrentName, setVideoCurrentName] = useState<string>("");
  const [videoQueueTotal, setVideoQueueTotal] = useState(0);
  const [videoQueueDone, setVideoQueueDone] = useState(0);
  const videoXhrRef = useRef<XMLHttpRequest | null>(null);
  const videoCancelRef = useRef(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [orderedProducts, setOrderedProducts] = useState<DBProduct[]>([]);
  const [reordering, setReordering] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategoryId, setFilterCategoryId] = useState("");
  const [filterSubcategoryId, setFilterSubcategoryId] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("default");
  const [filterApiKind, setFilterApiKind] = useState("");
  const [filterResellerLabel, setFilterResellerLabel] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showTelegramPublish, setShowTelegramPublish] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsData, setStatsData] = useState<any | null>(null);
  const [libPickerOpen, setLibPickerOpen] = useState<null | "image" | "video">(null);

  const handleLibrarySelect = useCallback((items: MediaLibraryItem[]) => {
    if (items.length === 0) return;
    setForm((f) => {
      const next = { ...f };
      for (const it of items) {
        if (it.type === "image") {
          if (next.image_urls.length >= 10) break;
          next.image_urls = [...next.image_urls, it.url];
          next.image_group_ids = [...next.image_group_ids, ""];
          if (!next.image_url) next.image_url = it.url;
        } else if (it.type === "video") {
          if (next.video_urls.length >= 10) break;
          next.video_urls = [...next.video_urls, it.url];
          next.video_group_ids = [...next.video_group_ids, ""];
        }
      }
      return next;
    });
    toast.success(`${items.length} média(s) ajouté(s) depuis la bibliothèque`);
  }, []);
  const touchStartY = useRef<number>(0);
  const touchCurrentItem = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Keep orderedProducts synced with props
  const displayProducts = useMemo(() => {
    if (orderedProducts.length > 0 && orderedProducts.length === products.length) {
      return orderedProducts;
    }
    return [...products].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }, [products, orderedProducts]);

  const callAdmin = async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await shopInvoke({
      body: { action, session_token: token, ...extra },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      return data;
    }
    return data;
  };

  const [apiSources, setApiSources] = useState<Record<string, { kind: string; label: string; markup_percent?: number; cost_price?: number; variant_costs?: Record<string, number> }>>({});
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = localStorage.getItem("plugs_market_token");
      if (!token) return;
      const { data } = await shopInvoke({
        body: { action: "list_product_api_sources", session_token: token },
      });
      if (!cancelled && data?.success) setApiSources(data.sources || {});
    })();
    return () => { cancelled = true; };
  }, [products.length]);

  /* ------------------------- Keys Storage (type KEYS) ------------------------ */
  const [keyPacks, setKeyPacks] = useState<KeyPackLite[]>([]);
  const [keyPackId, setKeyPackId] = useState<string>("");
  const [keyLinks, setKeyLinks] = useState<Record<string, string>>({});
  const [keyQty, setKeyQty] = useState<Record<string, number>>({});
  const [keysLoading, setKeysLoading] = useState(false);

  const loadKeyContext = async (productId?: string | null) => {
    setKeysLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data } = await keysInvoke({ body: { action: "overview", session_token: token } });
      if (data?.success) setKeyPacks((data.packs || []) as KeyPackLite[]);
      if (productId) {
        const { data: l } = await keysInvoke({ body: { action: "links_get", session_token: token, product_id: productId } });
        if (l?.success) {
          setKeyPackId(l.key_pack_id || "");
          const map: Record<string, string> = {};
          const qty: Record<string, number> = {};
          for (const link of l.links || []) {
            const key = normalizeKeyLabel(link.variant_label) || "__default__";
            map[key] = link.key_variant_id;
            qty[key] = Math.max(1, Number(link.keys_per_unit ?? 1));
          }
          setKeyLinks(map);
          setKeyQty(qty);
        }
      } else {
        setKeyPackId("");
        setKeyLinks({});
        setKeyQty({});
      }
    } catch { /* silencieux */ } finally {
      setKeysLoading(false);
    }
  };

  const keyPack = keyPacks.find((p) => p.id === keyPackId) || null;
  const setKeyLink = (label: string, keyVariantId: string) =>
    setKeyLinks((m) => ({ ...m, [normalizeKeyLabel(label)]: keyVariantId }));
  const getKeyLink = (label: string) => keyLinks[normalizeKeyLabel(label)] || "";
  const setKeyQtyFor = (label: string, qty: number) =>
    setKeyQty((m) => ({ ...m, [normalizeKeyLabel(label)]: qty }));
  const getKeyQty = (label: string) => Math.max(1, keyQty[normalizeKeyLabel(label)] ?? 1);
  const isKeysProduct = String(form.product_type || "").toUpperCase().includes("KEYS");
  const variantLabelsForKeys: string[] = (() => {
    const out: string[] = [];
    for (const g of form.variant_groups) {
      for (const v of g.variants) if (v.label.trim()) out.push(composeVariantLabel(g.name, v.label));
    }
    for (const v of form.variants) if (v.label.trim()) out.push(composeVariantLabel("", v.label));
    return out.length > 0 ? out : ["__default__"];
  })();



  // Source API du produit en cours d'édition (pour afficher le prix d'achat revendeur)
  const editApiSource = editProduct ? apiSources[editProduct.id] : undefined;
  const editMarkup = editApiSource?.markup_percent;


  // Prix d'achat figés à l'ouverture de l'édition (base de calcul du slider de marge)
  const formRef = useRef(form);
  formRef.current = form;
  const [baseCosts, setBaseCosts] = useState<Record<string, number>>({});
  const [marginPct, setMarginPct] = useState<number | null>(null);
  const gCostKey = (gi: number, vi: number, field: "price" | "promo") => `g${gi}:${vi}:${field}`;
  const lCostKey = (i: number, field: "price" | "promo") => `l${i}:${field}`;

  useEffect(() => {
    if (!editProduct || editMarkup == null || !(editMarkup >= 0)) {
      setBaseCosts({});
      setMarginPct(null);
      return;
    }
    const f = formRef.current;
    const map: Record<string, number> = {};
    // Coûts réels renvoyés par le fournisseur (resynchronisés) : prioritaires sur
    // le coût déduit du prix de vente local.
    const realCosts = editApiSource?.variant_costs || {};
    const realCost = (group: string, label: unknown) => {
      const c = Number(realCosts[`${group.trim().toLowerCase()}|${String(label ?? "").trim().toLowerCase()}`]);
      return Number.isFinite(c) && c > 0 ? c : null;
    };
    const put = (key: string, value: string | number | null | undefined, real?: number | null) => {
      if (real != null) { map[key] = Math.round(real * 100) / 100; return; }
      const n = typeof value === "number" ? value : parseFloat(String(value ?? ""));
      if (n && isFinite(n) && n > 0) map[key] = Math.round((n / (1 + editMarkup / 100)) * 100) / 100;
    };
    put("price", f.price, editApiSource?.cost_price != null ? Number(editApiSource.cost_price) : null);
    f.variant_groups.forEach((g, gi) =>
      g.variants.forEach((v, vi) => {
        const rc = realCost(g.name || "", v.label);
        put(gCostKey(gi, vi, "price"), v.price, rc);
        put(gCostKey(gi, vi, "promo"), v.promo_price, rc);
      }),
    );
    f.variants.forEach((v, i) => {
      const rc = realCost("", v.label);
      put(lCostKey(i, "price"), v.price, rc);
      put(lCostKey(i, "promo"), v.promo_price, rc);
    });
    setBaseCosts(map);
    setMarginPct(editMarkup);
  }, [editProduct?.id, editMarkup, editApiSource]);

  const applyMargin = (pct: number) => {
    setMarginPct(pct);
    const mul = 1 + pct / 100;
    const priced = (key: string, current: string) => {
      const cost = baseCosts[key];
      if (cost == null) return current;
      return (Math.round(cost * mul * 100) / 100).toFixed(2);
    };
    setForm((f) => ({
      ...f,
      price: priced("price", f.price),
      variant_groups: f.variant_groups.map((g, gi) => ({
        ...g,
        variants: g.variants.map((v, vi) => ({
          ...v,
          price: priced(gCostKey(gi, vi, "price"), v.price),
          promo_price: v.promo_price ? priced(gCostKey(gi, vi, "promo"), v.promo_price) : v.promo_price,
        })),
      })),
      variants: f.variants.map((v, i) => ({
        ...v,
        price: priced(lCostKey(i, "price"), v.price),
        promo_price: v.promo_price ? priced(lCostKey(i, "promo"), v.promo_price) : v.promo_price,
      })),
    }));
  };

  const costOf = (value: string | number | null | undefined) => {
    if (editMarkup == null || !(editMarkup >= 0)) return null;
    const price = typeof value === "number" ? value : parseFloat(String(value ?? ""));
    if (!price || !isFinite(price) || price <= 0) return null;
    return Math.round((price / (1 + editMarkup / 100)) * 100) / 100;
  };
  const CostLabel = ({
    value,
    strike = false,
    muted = false,
    costKey,
  }: { value: string | number | null | undefined; strike?: boolean; muted?: boolean; costKey?: string }) => {
    const cost = costKey && baseCosts[costKey] != null ? baseCosts[costKey] : costOf(value);
    if (cost == null) return null;
    const sell = typeof value === "number" ? value : parseFloat(String(value ?? ""));
    const profit = sell && isFinite(sell) ? Math.round((sell - cost) * 100) / 100 : null;
    return (
      <>
        <span
          className={`inline-flex items-baseline gap-1 text-[10px] leading-none px-1.5 py-1 rounded-md border ${
            muted
              ? "bg-muted/30 text-muted-foreground/70 border-border/40"
              : "bg-amber-500/[0.07] text-amber-300/90 border-amber-500/20"
          }`}
          title="Prix d'achat revendeur"
        >
          <span className="uppercase tracking-wide opacity-60">Achat</span>
          <span className={`font-medium tabular-nums ${strike ? "line-through decoration-[1.5px]" : ""}`}>
            {cost.toFixed(2)}€
          </span>
        </span>
        {profit != null && (
          <span
            className={`inline-flex items-baseline gap-1 text-[10px] leading-none px-1.5 py-1 rounded-md border ${
              muted
                ? "bg-muted/30 text-muted-foreground/70 border-border/40"
                : profit >= 0
                  ? "bg-emerald-500/[0.07] text-emerald-300/90 border-emerald-500/20"
                  : "bg-destructive/10 text-destructive border-destructive/30"
            }`}
            title="Bénéfice sur le prix de revente saisi"
          >
            <span className="uppercase tracking-wide opacity-60">Bénéf.</span>
            <span className={`font-medium tabular-nums ${strike ? "line-through decoration-[1.5px]" : ""}`}>
              {profit >= 0 ? "+" : ""}{profit.toFixed(2)}€
            </span>
          </span>
        )}
      </>
    );
  };





  const pendingScrollIdRef = useRef<string | null>(null);
  const scrollWatchRef = useRef<number | null>(null);

  const stopScrollWatch = () => {
    if (scrollWatchRef.current !== null) {
      window.clearInterval(scrollWatchRef.current);
      scrollWatchRef.current = null;
    }
  };

  // Ramène la liste sur le produit ciblé, en réessayant jusqu'à ce que la liste
  // soit rendue et stable (un refetch après sauvegarde remonte la liste et
  // annule un scroll trop précoce).
  const getScrollParent = (el: HTMLElement | null): HTMLElement | null => {
    let node = el?.parentElement || null;
    while (node) {
      const style = window.getComputedStyle(node);
      const overflowY = style.overflowY;
      if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  };

  const startScrollWatch = (id: string, timeoutMs = 4000) => {
    stopScrollWatch();
    pendingScrollIdRef.current = id;
    const deadline = Date.now() + timeoutMs;
    let stable = 0;
    let firstHitAt: number | null = null;
    const HOLD_MS = 600;

    // Toute interaction utilisateur annule immédiatement le recentrage :
    // sinon la liste "saccade" et remonte pendant que l'on défile.
    const abort = () => {
      pendingScrollIdRef.current = null;
      stopScrollWatch();
    };
    const opts = { passive: true, capture: true } as AddEventListenerOptions;
    window.addEventListener("wheel", abort, opts);
    window.addEventListener("touchstart", abort, opts);
    window.addEventListener("keydown", abort, opts);
    const cleanupListeners = () => {
      window.removeEventListener("wheel", abort, opts);
      window.removeEventListener("touchstart", abort, opts);
      window.removeEventListener("keydown", abort, opts);
    };

    const finish = () => {
      cleanupListeners();
      pendingScrollIdRef.current = null;
      stopScrollWatch();
    };

    scrollWatchRef.current = window.setInterval(() => {
      if (pendingScrollIdRef.current !== id) return finish();
      const el = document.querySelector(`[data-product-id="${id}"]`) as HTMLElement | null;
      if (el) {
        if (firstHitAt === null) firstHitAt = Date.now();
        const container = getScrollParent(el);
        const rect = el.getBoundingClientRect();
        let delta: number;
        if (container) {
          const cRect = container.getBoundingClientRect();
          const center = cRect.top + cRect.height / 2;
          delta = rect.top + rect.height / 2 - center;
        } else {
          delta = rect.top + rect.height / 2 - window.innerHeight / 2;
        }
        if (Math.abs(delta) < 24) stable++;
        else {
          stable = 0;
          if (container) {
            const max = container.scrollHeight - container.clientHeight;
            container.scrollTop = Math.max(0, Math.min(max, container.scrollTop + delta));
          } else {
            el.scrollIntoView({ behavior: "auto", block: "center" });
          }
        }
        if (stable >= 2 && Date.now() - firstHitAt > HOLD_MS) return finish();
      }
      if (Date.now() > deadline) finish();
    }, 100);
  };



  useEffect(() => stopScrollWatch, []);

  const enterForm = (mode: "add" | "edit", name?: string) => {
    stopScrollWatch();
    pendingScrollIdRef.current = null;
    setShowModal(true);
    onFormStateChange?.({ mode, productName: name });
    scrollToPageTop();
  };

  const exitForm = (scrollToId?: string) => {
    setShowModal(false);
    onFormStateChange?.(null);
    if (scrollToId) startScrollWatch(scrollToId);
  };

  const requestScrollTo = (id: string) => startScrollWatch(id);

  const openAdd = () => {
    setEditProduct(null);
    setForm(emptyForm);
    pendingScrollIdRef.current = null; stopScrollWatch();
    loadKeyContext(null);
    enterForm("add");
  };


  const openEdit = (p: DBProduct) => {
    setEditProduct(p);
    requestScrollTo(p.id);
    const ungrouped = (p.variants || []).filter((v) => !v.group_id);
    const groups = (p.variant_groups || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    const imgs = (p.image_urls && p.image_urls.length > 0) ? [...p.image_urls] : (p.image_url ? [p.image_url] : []);
    const vids = (p.video_urls && p.video_urls.length > 0) ? [...p.video_urls] : (p.video_url ? [p.video_url] : []);
    const imgGroups = Array.from({ length: imgs.length }, (_, i) => p.image_group_ids?.[i] || "");
    const vidGroups = Array.from({ length: vids.length }, (_, i) => p.video_group_ids?.[i] || "");
    setForm({
      name: p.name,
      description: p.description || "",
      price: String(p.price),
      image_url: p.image_url || "",
      image_urls: imgs,
      image_group_ids: imgGroups,
      video_urls: vids,
      video_group_ids: vidGroups,
      product_type: p.product_type || "MEET-UP",
      category_ids: [...p.category_ids],
      subcategory_ids: [...p.subcategory_ids],
      variants: ungrouped.map((v) => ({ label: v.label, price: String(v.price), promo_price: v.promo_price != null ? String(v.promo_price) : "", kinguin_product_id: v.kinguin_product_id ?? null, kinguin_margin_percent: v.kinguin_margin_percent ?? null })),
      variant_groups: groups.map((g) => ({
        client_id: g.id,
        name: g.name || "",
        variants: (p.variants || [])
          .filter((v) => v.group_id === g.id)
          .map((v) => ({ label: v.label, price: String(v.price), promo_price: v.promo_price != null ? String(v.promo_price) : "", kinguin_product_id: v.kinguin_product_id ?? null, kinguin_margin_percent: v.kinguin_margin_percent ?? null })),
      })),
      is_pinned: !!p.is_pinned,
      stats_public: !!p.stats_public,
      is_active: p.is_active !== false,
      referral_cashback_enabled: !!(p as any).referral_cashback_enabled,
      referral_cashback_percent: (p as any).referral_cashback_percent != null ? String((p as any).referral_cashback_percent) : "",
    });
    loadKeyContext(p.id);
    enterForm("edit", p.name);
  };



  const uploadOneImage = async (file: File): Promise<string | null> => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error(`Image trop lourde (max 10 Mo) — ${file.name}`);
      return null;
    }
    const signed = await callAdmin("create_product_image_upload_url", { file_name: file.name });
    if (!signed?.success || !signed?.signedUrl) {
      toast.error(signed?.error || "Impossible de préparer l'upload");
      return null;
    }
    const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || "";
    const uploadUrl = signed.signedUrl.startsWith("http")
      ? signed.signedUrl
      : `${supabaseUrl}/storage/v1${signed.signedUrl}`;
    setImageProgress(0);
    setImageCurrentName(file.name);
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      imageXhrRef.current = xhr;
      xhr.open("PUT", uploadUrl, true);
      xhr.setRequestHeader("Content-Type", file.type || "image/jpeg");
      xhr.setRequestHeader("x-upsert", "false");
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) setImageProgress(Math.round((ev.loaded / ev.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error(`HTTP ${xhr.status}: ${xhr.responseText?.slice(0, 200) || ""}`));
      };
      xhr.onerror = () => reject(new Error("Erreur réseau"));
      xhr.onabort = () => reject(new Error("Upload annulé"));
      xhr.send(file);
    });
    return signed.public_url as string;
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(e.target.files || []);
    if (rawFiles.length === 0) return;
    setUploading(true);
    imageCancelRef.current = false;
    setImageQueueTotal(rawFiles.length);
    setImageQueueDone(0);
    try {
      // Compression client (WebP + resize 2048px max) — réduit storage + bandwidth.
      // La limite de 10 Mo (uploadOneImage) reste appliquée sur le fichier final.
      const files: File[] = [];
      for (const f of rawFiles) {
        if (imageCancelRef.current) break;
        setImageCurrentName(f.name);
        try {
          files.push(await compressImage(f, { maxDim: 2048, quality: 0.85 }));
        } catch {
          files.push(f);
        }
      }
      for (let i = 0; i < files.length; i++) {
        if (imageCancelRef.current) break;
        try {
          const url = await uploadOneImage(files[i]);
          if (url) {
            setForm((f) => ({
              ...f,
              image_urls: [...f.image_urls, url],
              image_group_ids: [...f.image_group_ids, ""],
              image_url: f.image_url || url,
            }));
            setImageQueueDone((n) => n + 1);
          }
        } catch (err) {
          if (imageCancelRef.current) break;
          toast.error(`Erreur upload image${err instanceof Error ? `: ${err.message}` : ""}`);
        }
      }
      if (files.length > 0) toast.success(`${files.length} image(s) uploadée(s)`);
    } finally {
      setUploading(false);
      setImageProgress(0);
      setImageCurrentName("");
      setImageQueueTotal(0);
      setImageQueueDone(0);
      imageXhrRef.current = null;
      imageCancelRef.current = false;
      if (e.target) e.target.value = "";
    }
  };

  const cancelImageUpload = () => {
    imageCancelRef.current = true;
    imageXhrRef.current?.abort();
  };

  const setPrimaryImage = (idx: number) => {
    setForm((f) => {
      if (idx < 0 || idx >= f.image_urls.length) return f;
      const next = [...f.image_urls];
      const nextG = [...f.image_group_ids];
      const [pick] = next.splice(idx, 1);
      const [pickG] = nextG.splice(idx, 1);
      next.unshift(pick);
      nextG.unshift(pickG ?? "");
      return { ...f, image_urls: next, image_group_ids: nextG, image_url: next[0] || "" };
    });
  };

  const removeImage = (idx: number) => {
    setForm((f) => {
      const next = f.image_urls.filter((_, i) => i !== idx);
      const nextG = f.image_group_ids.filter((_, i) => i !== idx);
      return { ...f, image_urls: next, image_group_ids: nextG, image_url: next[0] || "" };
    });
  };

  const setImageGroup = (idx: number, groupId: string) => {
    setForm((f) => {
      const nextG = [...f.image_group_ids];
      while (nextG.length <= idx) nextG.push("");
      nextG[idx] = groupId;
      return { ...f, image_group_ids: nextG };
    });
  };

  const setVideoGroup = (idx: number, groupId: string) => {
    setForm((f) => {
      const nextG = [...f.video_group_ids];
      while (nextG.length <= idx) nextG.push("");
      nextG[idx] = groupId;
      return { ...f, video_group_ids: nextG };
    });
  };

  const uploadOneVideo = async (rawFile: File): Promise<string | null> => {
    // Limite stricte à 120 Mo pour garantir la compatibilité avec ffmpeg.wasm
    // sur iOS Safari (au-delà, l'onglet plante par manque de RAM wasm).
    if (rawFile.size > 120 * 1024 * 1024) {
      toast.error(`Vidéo trop lourde (max 120 Mo) — ${rawFile.name}`);
      return null;
    }

    // Optim : on lance la pré-signature en PARALLÈLE de la conversion
    // pour cacher la latence du round-trip serveur (~200-800 ms).
    let file = rawFile;
    setVideoCurrentName(rawFile.name);
    const transcodeToast = toast.loading(`Préparation de ${rawFile.name}…`);

    // Pré-signature anticipée avec le nom d'origine (le path stockage n'a pas
    // besoin de l'extension finale ; on uploade les octets quel que soit le format).
    const signedPromise = callAdmin("create_product_video_upload_url", { file_name: rawFile.name })
      .catch((e) => ({ success: false, error: e instanceof Error ? e.message : "prep failed" }));

    try {
      file = await ensureBrowserPlayableVideo(rawFile, (p) => {
        if (p.phase === "loading-ffmpeg") {
          toast.loading("Chargement du convertisseur vidéo (1ère fois ~30 Mo)…", { id: transcodeToast });
        } else if (p.phase === "transcode") {
          toast.loading(`Conversion en MP4 H.264… ${Math.round(p.ratio * 100)}%`, { id: transcodeToast });
        }
      });
      if (file !== rawFile) {
        toast.success(`Converti en MP4 (${(file.size / 1024 / 1024).toFixed(1)} Mo)`, { id: transcodeToast });
      } else {
        toast.dismiss(transcodeToast);
      }
    } catch (err) {
      console.warn("[product-video-upload] conversion fallback", err);
      toast.warning("Conversion impossible sur cet appareil, upload de la vidéo originale…", { id: transcodeToast });
      file = rawFile;
    }

    const signed = await signedPromise;
    if (!signed?.success || !signed?.signedUrl) {
      toast.error(signed?.error || "Impossible de préparer l'upload");
      return null;
    }
    setVideoProgress(0);
    setVideoCurrentName(file.name);

    // Wake lock pour éviter le throttling pendant l'upload
    let wake: { release: () => Promise<void> } | null = null;
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
      wake = (await nav.wakeLock?.request("screen")) || null;
    } catch { /* noop */ }

    try {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const timeoutId = window.setTimeout(() => {
          xhr.abort();
          reject(new Error("Upload vidéo trop long ou bloqué"));
        }, 20 * 60_000);
        videoXhrRef.current = xhr;
        const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string) || "";
        const uploadPath = String(signed.path || "");
        const token = String(signed.token || "");
        const uploadUrl = token && uploadPath && supabaseUrl
          ? `${supabaseUrl}/storage/v1/object/upload/sign/product-images/${encodeURI(uploadPath)}?token=${encodeURIComponent(token)}`
          : String(signed.signedUrl || "");
        // PUT binaire direct : pas de multipart/form-data → pas de doublage mémoire,
        // pas d'overhead d'encodage, et upload mesurable jusqu'au dernier octet.
        xhr.open("PUT", uploadUrl, true);
        xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
        xhr.setRequestHeader("x-upsert", "false");
        xhr.setRequestHeader("Cache-Control", "max-age=3600");
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) setVideoProgress(Math.round((ev.loaded / ev.total) * 100));
        };
        xhr.onload = () => {
          window.clearTimeout(timeoutId);
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`HTTP ${xhr.status}: ${xhr.responseText?.slice(0, 200) || ""}`));
        };
        xhr.onerror = () => {
          window.clearTimeout(timeoutId);
          reject(new Error("Erreur réseau"));
        };
        xhr.onabort = () => {
          window.clearTimeout(timeoutId);
          reject(new Error(videoCancelRef.current ? "Upload annulé" : "Upload interrompu"));
        };
        xhr.send(file);
      });
    } finally {
      try { await wake?.release(); } catch { /* noop */ }
    }
    return signed.public_url as string;
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingVideo(true);
    videoCancelRef.current = false;
    setVideoQueueTotal(files.length);
    setVideoQueueDone(0);
    let successCount = 0;
    try {
      // Concurrence limitée (2 en parallèle) : meilleur débit qu'en sériel
      // sans saturer la bande passante upload typique d'une fibre/4G.
      const CONCURRENCY = 2;
      let cursor = 0;
      const worker = async () => {
        while (!videoCancelRef.current) {
          const i = cursor++;
          if (i >= files.length) return;
          try {
            const url = await uploadOneVideo(files[i]);
            if (url) {
              setForm((f) => ({ ...f, video_urls: [...f.video_urls, url], video_group_ids: [...f.video_group_ids, ""] }));
              successCount += 1;
              setVideoQueueDone((n) => n + 1);
            }
          } catch (err) {
            if (videoCancelRef.current) return;
            toast.error(`Erreur upload vidéo${err instanceof Error ? `: ${err.message}` : ""}`);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
      if (!videoCancelRef.current && successCount > 0) toast.success(`${successCount} vidéo(s) uploadée(s)`);
    } finally {
      setUploadingVideo(false);
      setVideoProgress(0);
      setVideoCurrentName("");
      setVideoQueueTotal(0);
      setVideoQueueDone(0);
      videoXhrRef.current = null;
      videoCancelRef.current = false;
      if (e.target) e.target.value = "";
    }
  };

  

  const cancelVideoUpload = () => {
    videoCancelRef.current = true;
    videoXhrRef.current?.abort();
  };

  const toggleCategoryId = (id: string) => {
    setForm((f) => {
      const has = f.category_ids.includes(id);
      const newCatIds = has ? f.category_ids.filter((c) => c !== id) : [...f.category_ids, id];
      // Remove subcategories that no longer belong to selected categories
      const validSubCatIds = categories
        .filter((c) => newCatIds.includes(c.id))
        .flatMap((c) => c.subcategories.map((s) => s.id));
      return {
        ...f,
        category_ids: newCatIds,
        subcategory_ids: f.subcategory_ids.filter((s) => validSubCatIds.includes(s)),
      };
    });
  };

  const toggleSubcategoryId = (id: string) => {
    setForm((f) => ({
      ...f,
      subcategory_ids: f.subcategory_ids.includes(id)
        ? f.subcategory_ids.filter((s) => s !== id)
        : [...f.subcategory_ids, id],
    }));
  };

  const handleSave = async () => {
    if (!form.name.trim() || saving) return;
    setSaving(true);
    try {
    const payload = {
      name: form.name,
      description: form.description || null,
      price: parseFloat(form.price) || 0,
      image_url: form.image_urls[0] || form.image_url || null,
      image_urls: form.image_urls,
      image_group_ids: form.image_group_ids,
      video_urls: form.video_urls,
      video_group_ids: form.video_group_ids,
      video_url: form.video_urls[0] || null,
      product_type: form.product_type,
      is_pinned: form.is_pinned,
      stats_public: form.stats_public,
      
      is_active: form.is_active,
      referral_cashback_enabled: form.referral_cashback_enabled,
      referral_cashback_percent: form.referral_cashback_percent ? Math.max(0, Math.min(100, parseFloat(form.referral_cashback_percent) || 0)) : 0,
      category_ids: form.category_ids,
      subcategory_ids: form.subcategory_ids,
      variants: form.variants
        .filter((v) => v.label.trim())
        .map((v) => ({ label: v.label.trim(), price: parseFloat(v.price) || 0, promo_price: v.promo_price && parseFloat(v.promo_price) > 0 ? parseFloat(v.promo_price) : null })),
      variant_groups: form.variant_groups.map((g) => ({
        client_id: g.client_id,
        name: g.name.trim(),
        variants: g.variants
          .filter((v) => v.label.trim())
          .map((v) => ({ label: v.label.trim(), price: parseFloat(v.price) || 0, promo_price: v.promo_price && parseFloat(v.promo_price) > 0 ? parseFloat(v.promo_price) : null })),
      })),
    };

    let productId = editProduct?.id || "";
    if (editProduct) {
      await callAdmin("update_product", { id: editProduct.id, ...payload });
      pendingScrollIdRef.current = editProduct.id;
      toast.success("Produit modifié");
    } else {
      const res = await callAdmin("add_product", payload);
      toast.success("Produit ajouté");
      // Auto-post Discord (silencieux si désactivé)
      const newId = (res as any)?.id;
      if (newId) {
        productId = newId;
        discordProductAutopostInvoke({
          body: { product_id: newId, session_token: localStorage.getItem("plugs_market_token") },
        }).catch(() => { /* silent */ });
      }
    }

    // Liaisons Keys Storage (produits de type KEYS)
    if (productId && isKeysProduct) {
      const map: Record<string, string> = {};
      const qtyMap: Record<string, number> = {};
      for (const label of variantLabelsForKeys) {
        const linked = getKeyLink(label);
        if (linked) { map[label] = linked; qtyMap[label] = getKeyQty(label); }
      }
      const { data: kd } = await keysInvoke({
        body: {
          action: "links_save",
          session_token: localStorage.getItem("plugs_market_token"),
          product_id: productId,
          pack_id: keyPackId || null,
          map,
          qty_map: qtyMap,
        },
      });
      if (!kd?.success) toast.error(kd?.error || "Liaison des clés non enregistrée");
    }

    const savedId = editProduct?.id;

    exitForm(savedId);
    onRefetch();
    // Le refetch remonte la liste : on ré-arme la surveillance après son rendu.
    if (savedId) {
      window.setTimeout(() => startScrollWatch(savedId), 250);
    }



    } finally {
      setSaving(false);
    }
  };

  const addVariant = () => {
    setForm((f) => ({ ...f, variants: [...f.variants, { label: "", price: "", promo_price: "" }] }));
  };
  const removeVariant = (index: number) => {
    setForm((f) => ({ ...f, variants: f.variants.filter((_, i) => i !== index) }));
  };
  const updateVariant = (index: number, field: keyof VariantForm, value: string) => {
    setForm((f) => ({
      ...f,
      variants: f.variants.map((v, i) => (i === index ? { ...v, [field]: value } : v)),
    }));
  };

  // --- Variant group helpers ---
  const addGroup = () => {
    setForm((f) => ({
      ...f,
      variant_groups: [...f.variant_groups, { client_id: newGid(), name: "", variants: [{ label: "", price: "", promo_price: "" }] }],
    }));
  };
  const removeGroup = (gIndex: number) => {
    setForm((f) => ({ ...f, variant_groups: f.variant_groups.filter((_, i) => i !== gIndex) }));
  };
  const duplicateGroup = (gIndex: number) => {
    setForm((f) => {
      const src = f.variant_groups[gIndex];
      if (!src) return f;
      const copy: VariantGroupForm = {
        client_id: newGid(),
        name: src.name ? `${src.name} (copie)` : "",
        variants: src.variants.map((v) => ({ label: v.label, price: v.price, promo_price: v.promo_price })),
      };
      const next = [...f.variant_groups];
      next.splice(gIndex + 1, 0, copy);
      return { ...f, variant_groups: next };
    });
  };
  const updateGroupName = (gIndex: number, name: string) => {
    setForm((f) => ({
      ...f,
      variant_groups: f.variant_groups.map((g, i) => (i === gIndex ? { ...g, name } : g)),
    }));
  };
  const addGroupVariant = (gIndex: number) => {
    setForm((f) => ({
      ...f,
      variant_groups: f.variant_groups.map((g, i) =>
        i === gIndex ? { ...g, variants: [...g.variants, { label: "", price: "", promo_price: "" }] } : g,
      ),
    }));
  };
  const removeGroupVariant = (gIndex: number, vIndex: number) => {
    setForm((f) => ({
      ...f,
      variant_groups: f.variant_groups.map((g, i) =>
        i === gIndex ? { ...g, variants: g.variants.filter((_, j) => j !== vIndex) } : g,
      ),
    }));
  };
  const updateGroupVariant = (gIndex: number, vIndex: number, field: keyof VariantForm, value: string) => {
    setForm((f) => ({
      ...f,
      variant_groups: f.variant_groups.map((g, i) =>
        i === gIndex
          ? { ...g, variants: g.variants.map((v, j) => (j === vIndex ? { ...v, [field]: value } : v)) }
          : g,
      ),
    }));
  };
  const moveGroup = (gIndex: number, dir: -1 | 1) => {
    setForm((f) => {
      const next = [...f.variant_groups];
      const to = gIndex + dir;
      if (to < 0 || to >= next.length) return f;
      [next[gIndex], next[to]] = [next[to], next[gIndex]];
      return { ...f, variant_groups: next };
    });
  };
  const moveGroupVariant = (gIndex: number, vIndex: number, dir: -1 | 1) => {
    setForm((f) => ({
      ...f,
      variant_groups: f.variant_groups.map((g, i) => {
        if (i !== gIndex) return g;
        const vs = [...g.variants];
        const to = vIndex + dir;
        if (to < 0 || to >= vs.length) return g;
        [vs[vIndex], vs[to]] = [vs[to], vs[vIndex]];
        return { ...g, variants: vs };
      }),
    }));
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Supprimer "${name}" ?`)) return;
    await callAdmin("delete_product", { id });
    toast.success("Produit supprimé");
    onRefetch();
  };

  const handleDuplicate = async (p: DBProduct) => {
    const ungrouped = (p.variants || []).filter((v) => !v.group_id);
    const groups = (p.variant_groups || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    const payload = {
      name: p.name + " (copie)",
      description: p.description || null,
      price: p.price,
      image_url: p.image_url || null,
      image_urls: (p.image_urls && p.image_urls.length > 0) ? [...p.image_urls] : (p.image_url ? [p.image_url] : []),
      image_group_ids: [...(p.image_group_ids || [])],
      video_urls: (p.video_urls && p.video_urls.length > 0) ? [...p.video_urls] : (p.video_url ? [p.video_url] : []),
      video_group_ids: [...(p.video_group_ids || [])],
      video_url: p.video_url || (p.video_urls?.[0] || null),
      product_type: p.product_type || "MEET-UP",
      is_pinned: false,
      stats_public: !!p.stats_public,
      
      is_active: p.is_active !== false,
      referral_cashback_enabled: !!(p as any).referral_cashback_enabled,
      referral_cashback_percent: Number((p as any).referral_cashback_percent ?? 0),
      category_ids: [...p.category_ids],
      subcategory_ids: [...p.subcategory_ids],
      variants: ungrouped.map((v) => ({ label: v.label, price: v.price, promo_price: v.promo_price })),
      variant_groups: groups.map((g) => ({
        client_id: g.id,
        name: g.name || "",
        variants: (p.variants || [])
          .filter((v) => v.group_id === g.id)
          .map((v) => ({ label: v.label, price: v.price, promo_price: v.promo_price })),
      })),
    };
    const res = await callAdmin("add_product", payload);
    if (res?.success) {
      toast.success("Produit dupliqué");
      onRefetch();
    }
  };

  // Get available subcategories from selected categories
  const availableSubcategories = useMemo(() => {
    return categories
      .filter((c) => form.category_ids.includes(c.id))
      .flatMap((c) => c.subcategories.map((s) => ({ ...s, categoryName: c.name })));
  }, [categories, form.category_ids]);

  // Drag & Drop handlers
  const handleDragStart = (index: number) => {
    setDragIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setOverIndex(index);
  };

  const handleDrop = async (index: number) => {
    if (dragIndex === null || dragIndex === index) {
      setDragIndex(null);
      setOverIndex(null);
      return;
    }
    const items = [...displayProducts];
    const [moved] = items.splice(dragIndex, 1);
    items.splice(index, 0, moved);
    setOrderedProducts(items);
    setDragIndex(null);
    setOverIndex(null);
    await saveOrder(items);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  // Touch drag handlers for mobile
  const handleTouchStart = (e: React.TouchEvent, index: number) => {
    touchStartY.current = e.touches[0].clientY;
    touchCurrentItem.current = index;
    setDragIndex(index);
  };

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (touchCurrentItem.current === null || !listRef.current) return;
    const touch = e.touches[0];
    const elements = listRef.current.querySelectorAll("[data-drag-item]");
    for (let i = 0; i < elements.length; i++) {
      const rect = elements[i].getBoundingClientRect();
      if (touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
        setOverIndex(i);
        break;
      }
    }
  }, []);

  const handleTouchEnd = async () => {
    if (touchCurrentItem.current !== null && overIndex !== null && touchCurrentItem.current !== overIndex) {
      const items = [...displayProducts];
      const [moved] = items.splice(touchCurrentItem.current, 1);
      items.splice(overIndex, 0, moved);
      setOrderedProducts(items);
      await saveOrder(items);
    }
    touchCurrentItem.current = null;
    setDragIndex(null);
    setOverIndex(null);
  };

  const saveOrder = async (items: DBProduct[]) => {
    setReordering(true);
    const product_ids = items.map((p) => p.id);
    await callAdmin("reorder_products", { product_ids });
    toast.success("Ordre mis à jour");
    setReordering(false);
    onRefetch();
  };

  const API_KIND_LABELS: Record<string, string> = {
    reseller: "API Revendeur",
    kinguin: "Kinguin",
    bitrefill: "Bitrefill",
    cbdeau: "CBD Eau",
  };

  const apiKindOptions = useMemo(() => {
    const kinds = new Set<string>();
    for (const p of displayProducts) {
      const k = apiSources[p.id]?.kind;
      if (k) kinds.add(k);
    }
    return [...kinds].map((k) => ({ value: k, label: API_KIND_LABELS[k] || k }));
  }, [displayProducts, apiSources]);

  const resellerSupplierOptions = useMemo(() => {
    const labels = new Set<string>();
    for (const p of displayProducts) {
      const s = apiSources[p.id];
      if (s?.kind === "reseller" && s.label) labels.add(s.label);
    }
    return [...labels].sort((a, b) => a.localeCompare(b));
  }, [displayProducts, apiSources]);

  const filteredProducts = useMemo(() => {
    let result = displayProducts;

    // Category / subcategory filter
    if (filterCategoryId) {
      result = result.filter((p) => p.category_ids.includes(filterCategoryId));
    }
    if (filterSubcategoryId) {
      result = result.filter((p) => p.subcategory_ids.includes(filterSubcategoryId));
    }

    // API type filter
    if (filterApiKind === "none") {
      result = result.filter((p) => !apiSources[p.id]);
    } else if (filterApiKind) {
      result = result.filter((p) => apiSources[p.id]?.kind === filterApiKind);
    }

    // Reseller supplier filter
    if (filterResellerLabel) {
      result = result.filter(
        (p) => apiSources[p.id]?.kind === "reseller" && apiSources[p.id]?.label === filterResellerLabel
      );
    }

    // Search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((p) =>
        p.name.toLowerCase().includes(q) || p.description?.toLowerCase().includes(q)
      );
    }

    // Sort
    if (sortBy === "alpha") {
      result = [...result].sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === "recent") {
      result = [...result].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
    }

    return result;
  }, [displayProducts, searchQuery, filterCategoryId, filterSubcategoryId, sortBy, filterApiKind, filterResellerLabel, apiSources]);

  const hasActiveFilters =
    filterCategoryId !== "" || filterSubcategoryId !== "" || sortBy !== "default" ||
    filterApiKind !== "" || filterResellerLabel !== "";

  return (
    <div className="space-y-4">
      {!showModal && (<>

      <div className="flex items-center gap-2">
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="🔍 Rechercher un produit..."
          className="flex-1"
        />
        <FiltersPopup
          open={showFilters}
          onOpenChange={setShowFilters}
          categories={categories}
          selectedCategoryId={filterCategoryId}
          onCategoryChange={setFilterCategoryId}
          selectedSubcategoryId={filterSubcategoryId}
          onSubcategoryChange={setFilterSubcategoryId}
          sortBy={sortBy}
          onSortChange={setSortBy}
          apiKindOptions={apiKindOptions}
          selectedApiKind={filterApiKind}
          onApiKindChange={(v) => {
            setFilterApiKind(v);
            if (v !== "reseller") setFilterResellerLabel("");
          }}
          resellerSupplierOptions={resellerSupplierOptions}
          selectedResellerSupplier={filterResellerLabel}
          onResellerSupplierChange={setFilterResellerLabel}
          resultCount={filteredProducts.length}
          hasActiveFilters={hasActiveFilters}
        />

      </div>
      
        <Button className="w-full gap-2" onClick={openAdd}>
          <Plus size={16} /> Ajouter un produit
        </Button>
      </>)}

      {showModal && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 sticky top-0 z-20 bg-background/95 app-safe-top backdrop-blur-sm -mx-4 px-4 py-3 mb-2 border-b border-border">
            <Button variant="ghost" size="icon" onClick={() => exitForm(editProduct?.id)} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <h2 className="font-display text-xl font-bold neon-text flex-1 truncate">
              {editProduct ? "Modifier le produit" : "Nouveau produit"}
            </h2>
          </div>
          <div className="space-y-4 py-2">

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">Titre</label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Nom du produit..."
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">Description</label>
              <Textarea
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Description..."
                rows={3}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">Prix (€)</label>
              <Input
                type="number"
                value={form.price}
                onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                placeholder="Prix (€)..."
                step="0.01"
                min="0"
              />
              {editApiSource && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/30">
                    API · {editApiSource.label}
                  </span>
                  <CostLabel value={form.price} costKey="price" />
                  {editMarkup != null && (
                    <span className="text-[10px] text-muted-foreground">marge d'origine {editMarkup}%</span>
                  )}
                </div>
              )}
              {editApiSource?.kind === "reseller" && marginPct != null && (
                <div className="mt-2 rounded-xl border border-border bg-secondary/30 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-foreground">Marge de revente (tous les tarifs)</span>
                    <span className="text-xs font-semibold text-primary tabular-nums">{marginPct}%</span>
                  </div>
                  <Slider
                    value={[marginPct]}
                    onValueChange={(v) => applyMargin(v[0])}
                    min={0}
                    max={300}
                    step={1}
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Applique la marge sur le prix principal et toutes les déclinaisons. Tu peux ensuite ajuster
                    chaque tarif manuellement.
                  </p>
                </div>
              )}

            </div>


            {/* Cashback parrainage */}
            <div className="rounded-xl border border-border bg-secondary/30 p-3 space-y-3">
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, referral_cashback_enabled: !f.referral_cashback_enabled }))}
                className="w-full flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2 text-left">
                  <TrendingUp size={16} className={form.referral_cashback_enabled ? "text-primary" : "text-muted-foreground"} />
                  <div>
                    <div className="text-sm font-medium text-foreground">Cashback parrainage</div>
                    <div className="text-[11px] text-muted-foreground">
                      Crédite un % au parrain (POSTAL & SERVICES uniquement, parrain inscrit)
                    </div>
                  </div>
                </div>
                <span
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                    form.referral_cashback_enabled ? "bg-primary border-primary" : "bg-secondary border-border"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-background transition-transform ${
                      form.referral_cashback_enabled ? "translate-x-5" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>
              {form.referral_cashback_enabled && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">Pourcentage reversé au parrain (%)</label>
                  <Input
                    type="number"
                    value={form.referral_cashback_percent}
                    onChange={(e) => setForm((f) => ({ ...f, referral_cashback_percent: e.target.value }))}
                    placeholder="ex: 5"
                    step="0.01"
                    min="0"
                    max="100"
                  />
                </div>
              )}
            </div>


            {/* Product Types (multi-select) */}
            {(() => {
              const typesLocked = editApiSource?.kind === "reseller";
              return (
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground">
                    Type(s) de produit{" "}
                    <span className="text-muted-foreground font-normal">
                      {typesLocked ? "— imposé par le fournisseur revendeur" : "— sélection multiple possible"}
                    </span>
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PRODUCT_TYPES.map((type) => {
                      const selected = form.product_type.split(",").map((s) => s.trim()).filter(Boolean);
                      const isOn = selected.includes(type);
                      if (typesLocked && !isOn) return null;
                      return (
                        <button
                          key={type}
                          type="button"
                          disabled={typesLocked}
                          onClick={() => {
                            if (typesLocked) return;
                            const next = isOn
                              ? selected.filter((t) => t !== type)
                              : [...selected, type];
                            setForm((f) => ({
                              ...f,
                              product_type: next.length > 0 ? next.join(",") : "MEET-UP",
                            }));
                          }}
                          className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors text-left ${
                            isOn
                              ? "bg-primary/20 border-primary text-primary"
                              : "bg-secondary border-border text-muted-foreground hover:border-primary/50"
                          } ${typesLocked ? "opacity-80 cursor-not-allowed" : ""}`}
                        >
                          {typesLocked ? (
                            <Lock size={12} className="inline mr-1.5" />
                          ) : (
                            <Tag size={12} className="inline mr-1.5" />
                          )}
                          {type}
                        </button>
                      );
                    })}
                  </div>
                  {typesLocked && (
                    <p className="text-[11px] text-muted-foreground">
                      Ce produit provient de l'API revendeur : son type est synchronisé avec celui du fournisseur.
                    </p>
                  )}
                </div>
              );
            })()}


            {/* Multi-select Menus */}
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Menus</label>
              <div className="space-y-1.5 max-h-32 overflow-y-auto rounded-lg border border-border p-2">
                {categories.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 cursor-pointer py-1 px-1 rounded-sm hover:bg-secondary transition-colors">
                    <Checkbox
                      checked={form.category_ids.includes(c.id)}
                      onCheckedChange={() => toggleCategoryId(c.id)}
                     
                    />
                    <span className="text-sm text-foreground">{c.name}</span>
                  </label>
                ))}
                {categories.length === 0 && (
                  <p className="text-xs text-muted-foreground py-1">Aucun menu</p>
                )}
              </div>
            </div>

            {/* Multi-select Sous-catégories */}
            {availableSubcategories.length > 0 && (
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Sous-catégories</label>
                <div className="space-y-1.5 max-h-32 overflow-y-auto rounded-lg border border-border p-2">
                  {availableSubcategories.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 cursor-pointer py-1 px-1 rounded-sm hover:bg-secondary transition-colors">
                      <Checkbox
                        checked={form.subcategory_ids.includes(s.id)}
                        onCheckedChange={() => toggleSubcategoryId(s.id)}
                       
                      />
                      <span className="text-sm text-foreground">{s.name}</span>
                      <span className="text-[10px] text-muted-foreground ml-auto">{s.categoryName}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Selected tags preview */}
            {(form.category_ids.length > 0 || form.subcategory_ids.length > 0) && (
              <div className="flex flex-wrap gap-1.5">
                {form.category_ids.map((cid) => {
                  const cat = categories.find((c) => c.id === cid);
                  return cat ? (
                    <span key={cid} className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-primary/10 text-primary text-[10px] font-medium border border-primary/20">
                      {cat.name}
                      {<button onClick={() => toggleCategoryId(cid)} className="hover:text-destructive"><X size={10} /></button>}
                    </span>
                  ) : null;
                })}
                {form.subcategory_ids.map((sid) => {
                  const sub = availableSubcategories.find((s) => s.id === sid);
                  return sub ? (
                    <span key={sid} className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-secondary text-foreground text-[10px] font-medium border border-border">
                      {sub.name}
                      {<button onClick={() => toggleSubcategoryId(sid)} className="hover:text-destructive"><X size={10} /></button>}
                    </span>
                  ) : null;
                })}
              </div>
            )}


            {/* Toggle: produit actif dans la boutique */}
            <button
              type="button"
              onClick={() => setForm((f) => ({ ...f, is_active: !f.is_active }))}
              className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-all ${
                form.is_active
                  ? "bg-emerald-500/10 border-emerald-500/60 text-foreground"
                  : "bg-destructive/10 border-destructive/60 text-foreground"
              }`}
            >
              <span className="flex items-center gap-2 text-left">
                {form.is_active ? <Eye size={16} className="text-emerald-400" /> : <EyeOff size={16} className="text-destructive" />}
                <span className="text-sm font-medium">
                  {form.is_active
                    ? "Produit actif (visible côté utilisateur)"
                    : "Produit désactivé (invisible côté utilisateur)"}
                </span>
              </span>
              <span
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors ${
                  form.is_active ? "bg-emerald-500 border-emerald-500" : "bg-destructive border-destructive"
                }`}
                aria-hidden
              >
                <span
                  className={`inline-block h-5 w-5 m-0.5 rounded-full bg-background shadow-sm transition-transform ${
                    form.is_active ? "translate-x-5" : ""
                  }`}
                />
              </span>
            </button>

            {/* Pin / Best-Seller */}
            <button
              type="button"
              onClick={() => setForm((f) => ({ ...f, is_pinned: !f.is_pinned }))}
              className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-all ${
                form.is_pinned
                  ? "bg-gradient-to-r from-primary/25 via-accent/15 to-primary/25 border-primary ring-1 ring-primary text-foreground shadow-[0_0_18px_-4px_hsl(var(--primary)/0.6)]"
                  : "bg-secondary/40 border-border text-muted-foreground hover:border-primary/40"
              }`}
            >
              <span className="flex items-center gap-2">
                <Star size={16} className={form.is_pinned ? "text-primary fill-current" : ""} />
                <span className="text-sm font-medium">Best-Seller</span>
              </span>
              <span
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors ${
                  form.is_pinned ? "bg-primary border-primary" : "bg-secondary border-border"
                }`}
                aria-hidden
              >
                <span
                  className={`inline-block h-5 w-5 m-0.5 rounded-full bg-background shadow-sm transition-transform ${
                    form.is_pinned ? "translate-x-5" : ""
                  }`}
                />
              </span>
            </button>

            {/* Variant groups (Type de produit + déclinaisons) */}

            <div className="space-y-3">
              <label className="text-sm font-medium text-foreground">Types & déclinaisons de prix</label>

              {isKeysProduct && (
                <div className="p-3 rounded-xl border border-primary/30 bg-primary/5 space-y-2">
                  <p className="text-xs font-semibold flex items-center gap-1.5 text-primary">
                    <KeyRound size={13} /> Livraison par clés (Keys Storage)
                  </p>
                  <Select value={keyPackId || "__none__"} onValueChange={(v) => { setKeyPackId(v === "__none__" ? "" : v); setKeyLinks({}); setKeyQty({}); }}>
                    <SelectTrigger className="h-9"><SelectValue placeholder={keysLoading ? "Chargement…" : "Pack de clés"} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Aucun (désactiver)</SelectItem>
                      {keyPacks.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p className="text-[10px] text-muted-foreground">
                    Choisis le pack, puis la variante de clés sous chaque déclinaison. Les liaisons sont enregistrées avec le produit.
                  </p>
                  {keyPacks.length === 0 && !keysLoading && (
                    <p className="text-[10px] text-amber-400">Aucun pack de clés — crée-en un dans Keys Storage.</p>
                  )}
                  {variantLabelsForKeys[0] === "__default__" && keyPackId && (
                    <KeyVariantSelect
                      label="Produit sans déclinaison"
                      value={getKeyLink("__default__")}
                      variants={keyPack?.variants || []}
                      onChange={(v) => setKeyLink("__default__", v)}
                      qty={getKeyQty("__default__")}
                      onQtyChange={(n) => setKeyQtyFor("__default__", n)}
                    />
                  )}
                </div>
              )}



              {form.variant_groups.map((g, gi) => (
                <div key={g.client_id} className="space-y-2 p-3 rounded-xl border border-border bg-secondary/30">
                  <div className="flex items-center gap-2">
                    <div className="flex flex-col -my-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveGroup(gi, -1)}
                        disabled={gi === 0}
                        className="h-4 w-5 flex items-center justify-center text-muted-foreground hover:text-primary disabled:opacity-30"
                        title="Monter ce type"
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveGroup(gi, 1)}
                        disabled={gi === form.variant_groups.length - 1}
                        className="h-4 w-5 flex items-center justify-center text-muted-foreground hover:text-primary disabled:opacity-30"
                        title="Descendre ce type"
                      >
                        <ChevronDown size={12} />
                      </button>
                    </div>
                    <Layers size={14} className="text-primary shrink-0" />
                    <Input
                      value={g.name}
                      onChange={(e) => updateGroupName(gi, e.target.value)}
                      placeholder="Nom du type (optionnel — ex: Bleu)"
                      className="flex-1 h-9"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      title="Dupliquer ce type"
                      onClick={() => duplicateGroup(gi)}
                    >
                      <Copy size={14} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive shrink-0"
                      title="Supprimer ce type"
                      onClick={() => removeGroup(gi)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>

                  {g.variants.length > 0 && (
                    <div className="grid grid-cols-[18px_1fr_80px_80px_28px] gap-1.5 items-center px-1 text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                      <span />
                      <span>Paramètre</span>
                      <span className="text-center">Prix</span>
                      <span className="text-center text-primary">Promo</span>
                      <span />
                    </div>
                  )}

                  {g.variants.map((v, vi) => {
                    const hasPromo = !!v.promo_price && parseFloat(v.promo_price) > 0;
                    return (
                      <div key={vi} className="space-y-1">
                        <div className="grid grid-cols-[18px_1fr_80px_80px_28px] gap-1.5 items-center">
                          <div className="flex flex-col -my-1">
                            <button
                              type="button"
                              onClick={() => moveGroupVariant(gi, vi, -1)}
                              disabled={vi === 0}
                              className="h-4 w-[18px] flex items-center justify-center text-muted-foreground hover:text-primary disabled:opacity-30"
                              title="Monter"
                            >
                              <ChevronUp size={11} />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveGroupVariant(gi, vi, 1)}
                              disabled={vi === g.variants.length - 1}
                              className="h-4 w-[18px] flex items-center justify-center text-muted-foreground hover:text-primary disabled:opacity-30"
                              title="Descendre"
                            >
                              <ChevronDown size={11} />
                            </button>
                          </div>
                          <Input
                            value={v.label}
                            onChange={(e) => updateGroupVariant(gi, vi, "label", e.target.value)}
                            placeholder="ex: 1g"
                            className="h-9"
                          />
                          <Input
                            type="number"
                            value={v.price}
                            onChange={(e) => updateGroupVariant(gi, vi, "price", e.target.value)}
                            placeholder="0.00"
                            step="0.01"
                            min="0"
                            className={`h-9 text-right ${hasPromo ? "line-through opacity-60" : ""}`}
                          />
                          <Input
                            type="number"
                            value={v.promo_price}
                            onChange={(e) => updateGroupVariant(gi, vi, "promo_price", e.target.value)}
                            placeholder="—"
                            step="0.01"
                            min="0"
                            className="h-9 text-right text-primary border-primary/30"
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive shrink-0"
                            onClick={() => removeGroupVariant(gi, vi)}
                          >
                            <Trash2 size={12} />
                          </Button>
                        </div>
                        {editApiSource && (() => {
                          const hasPromo = !!v.promo_price && parseFloat(v.promo_price) > 0;
                          return (
                            <div className="ml-[26px] flex flex-wrap items-center gap-1.5">
                              <CostLabel value={v.price} costKey={gCostKey(gi, vi, "price")} strike={hasPromo} muted={hasPromo} />
                              {hasPromo && <CostLabel value={v.promo_price} costKey={gCostKey(gi, vi, "promo")} />}
                            </div>

                          );
                        })()}

                        {v.kinguin_product_id && (
                          <a
                            href={`https://www.kinguin.net/category/${v.kinguin_product_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ml-[26px] inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-violet-500/10 text-violet-300 border border-violet-500/30 hover:bg-violet-500/20"
                          >
                            🔗 Lié à Kinguin #{v.kinguin_product_id}
                            {v.kinguin_margin_percent != null && ` · marge ${v.kinguin_margin_percent}%`}
                          </a>
                        )}

                        {isKeysProduct && keyPackId && v.label.trim() && (
                          <div className="ml-[26px]">
                            <KeyVariantSelect
                              label={composeVariantLabel(g.name, v.label)}
                              value={getKeyLink(composeVariantLabel(g.name, v.label))}
                              variants={keyPack?.variants || []}
                              onChange={(val) => setKeyLink(composeVariantLabel(g.name, v.label), val)}
                              qty={getKeyQty(composeVariantLabel(g.name, v.label))}
                              onQtyChange={(n) => setKeyQtyFor(composeVariantLabel(g.name, v.label), n)}
                            />
                          </div>
                        )}
                      </div>

                    );
                  })}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full gap-1"
                    onClick={() => addGroupVariant(gi)}
                  >
                    <Plus size={14} /> Ajouter une déclinaison
                  </Button>
                </div>
              ))}

              <Button type="button" variant="outline" size="sm" className="w-full gap-1" onClick={addGroup}>
                <Layers size={14} /> Ajouter un type de produit
              </Button>

              {/* Legacy ungrouped variants (kept for retro-compat) */}
              {form.variants.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Déclinaisons sans type</p>
                  <div className="grid grid-cols-[1fr_80px_80px_28px] gap-1.5 items-center px-1 text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                    <span>Paramètre</span>
                    <span className="text-center">Prix</span>
                    <span className="text-center text-primary">Promo</span>
                    <span />
                  </div>
                  {form.variants.map((v, i) => {
                    const hasPromo = !!v.promo_price && parseFloat(v.promo_price) > 0;
                    return (
                      <div key={i} className="space-y-1">
                        <div className="grid grid-cols-[1fr_80px_80px_28px] gap-1.5 items-center">
                          <Input
                            value={v.label}
                            onChange={(e) => updateVariant(i, "label", e.target.value)}
                            placeholder="ex: 1g"
                            className="h-9"
                          />
                          <Input
                            type="number"
                            value={v.price}
                            onChange={(e) => updateVariant(i, "price", e.target.value)}
                            placeholder="0.00"
                            step="0.01"
                            min="0"
                            className={`h-9 text-right ${hasPromo ? "line-through opacity-60" : ""}`}
                          />
                          <Input
                            type="number"
                            value={v.promo_price}
                            onChange={(e) => updateVariant(i, "promo_price", e.target.value)}
                            placeholder="—"
                            step="0.01"
                            min="0"
                            className="h-9 text-right text-primary border-primary/30"
                          />
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive shrink-0" onClick={() => removeVariant(i)}>
                            <Trash2 size={12} />
                          </Button>
                        </div>
                        {editApiSource && (() => {
                          const hasPromo = !!v.promo_price && parseFloat(v.promo_price) > 0;
                          return (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <CostLabel value={v.price} costKey={lCostKey(i, "price")} strike={hasPromo} muted={hasPromo} />
                              {hasPromo && <CostLabel value={v.promo_price} costKey={lCostKey(i, "promo")} />}

                            </div>
                          );
                        })()}

                        {v.kinguin_product_id && (
                          <a
                            href={`https://www.kinguin.net/category/${v.kinguin_product_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-violet-500/10 text-violet-300 border border-violet-500/30 hover:bg-violet-500/20"
                          >
                            🔗 Lié à Kinguin #{v.kinguin_product_id}
                            {v.kinguin_margin_percent != null && ` · marge ${v.kinguin_margin_percent}%`}
                          </a>
                        )}

                        {isKeysProduct && keyPackId && v.label.trim() && (
                          <KeyVariantSelect
                            label={v.label.trim()}
                            value={getKeyLink(v.label.trim())}
                            variants={keyPack?.variants || []}
                            onChange={(val) => setKeyLink(v.label.trim(), val)}
                            qty={getKeyQty(v.label.trim())}
                            onQtyChange={(n) => setKeyQtyFor(v.label.trim(), n)}
                          />
                        )}
                      </div>

                    );
                  })}
                </div>
              )}

              {form.variant_groups.length === 0 && form.variants.length === 0 && (
                <Button type="button" variant="ghost" size="sm" className="w-full gap-1 text-xs text-muted-foreground" onClick={addVariant}>
                  <Plus size={12} /> ou ajouter une déclinaison sans type
                </Button>
              )}
            </div>


            {/* Toggle stats publiques */}
            <button
              type="button"
              onClick={() => setForm((f) => ({ ...f, stats_public: !f.stats_public }))}
              className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-all ${
                form.stats_public
                  ? "bg-emerald-500/10 border-emerald-500/60 text-foreground"
                  : "bg-secondary/40 border-border text-muted-foreground hover:border-primary/40"
              }`}
            >
              <span className="flex items-center gap-2">
                {form.stats_public ? <Eye size={16} className="text-emerald-400" /> : <EyeOff size={16} />}
                <span className="text-sm font-medium text-left">
                  Stats de vente {form.stats_public ? "publiques" : "privées (admin uniquement)"}
                </span>
              </span>
              <span
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors ${
                  form.stats_public ? "bg-emerald-500 border-emerald-500" : "bg-secondary border-border"
                }`}
                aria-hidden
              >
                <span
                  className={`inline-block h-5 w-5 m-0.5 rounded-full bg-background shadow-sm transition-transform ${
                    form.stats_public ? "translate-x-5" : ""
                  }`}
                />
              </span>
            </button>

            {/* Voir statistiques de vente (édition seulement) */}
            {editProduct && (
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  setShowStats(true);
                  setStatsLoading(true);
                  setStatsData(null);
                  const res = await callAdmin("get_product_stats", { product_id: editProduct.id });
                  setStatsLoading(false);
                  if (res?.success) setStatsData(res.stats);
                }}
                className="w-full gap-2 border-primary/40 hover:border-primary"
              >
                <BarChart3 size={16} className="text-primary" />
                Voir les statistiques de vente
              </Button>
            )}

            {/* Images (multi) */}
            <div className="space-y-2">
              {form.image_urls.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {form.image_urls.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="relative group space-y-1">
                      <div className="relative">
                        <img src={url} alt={`Image ${idx + 1}`} className={`w-full h-24 object-cover rounded-lg border ${idx === 0 ? "border-primary" : "border-border"}`} />
                        {idx === 0 && (
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center gap-1">
                            <Star size={10} className="fill-current" />
                            Principale
                          </span>
                        )}
                        {idx !== 0 && (
                          <button
                            type="button"
                            onClick={() => setPrimaryImage(idx)}
                            className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-full bg-background/80 text-foreground text-[10px] font-medium hover:bg-primary hover:text-primary-foreground transition-colors flex items-center gap-1"
                            title="Définir comme principale"
                          >
                            <Star size={10} />
                            Principale
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          className="absolute top-1 right-1 bg-destructive text-destructive-foreground rounded-full p-0.5"
                          aria-label="Supprimer l'image"
                        >
                          <X size={12} />
                        </button>
                      </div>
                      {form.variant_groups.length > 0 && (
                        <select
                          value={form.image_group_ids[idx] || ""}
                          onChange={(e) => setImageGroup(idx, e.target.value)}
                          className="w-full h-7 text-[10px] rounded-md bg-secondary border border-border px-1 text-foreground"
                          title="Associer à un type de variante"
                        >
                          <option value="">Tous les types</option>
                          {form.variant_groups.map((g, gi) => (
                            <option key={g.client_id} value={g.client_id}>
                              {g.name?.trim() || `Type ${gi + 1}`}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {uploading ? (
                <div className="space-y-2 px-3 py-2 rounded-lg border border-primary/40 bg-card">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm text-foreground min-w-0">
                      <Loader2 size={14} className="animate-spin text-primary shrink-0" />
                      <span className="truncate">
                        {imageQueueTotal > 1
                          ? `Image ${imageQueueDone + 1}/${imageQueueTotal} — ${imageCurrentName} (${imageProgress}%)`
                          : `Upload image… ${imageProgress}%`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={cancelImageUpload}
                      className="text-xs text-destructive hover:underline shrink-0"
                    >
                      Annuler
                    </button>
                  </div>
                  <Progress value={imageProgress} className="h-2" />
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <label className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border cursor-pointer hover:border-primary transition-colors">
                    <ImageIcon size={16} className="text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Ajouter des images (max 10 Mo)</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={handleImageUpload}
                      disabled={uploading}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setLibPickerOpen("image")}
                    className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-primary/30 text-primary hover:bg-primary/10 transition-colors text-sm"
                  >
                    <FolderOpen size={16} /> Bibliothèque
                  </button>
                </div>
              )}
            </div>

            {/* Videos (multi) */}
            <div className="space-y-2">
              {form.video_urls.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  {form.video_urls.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="space-y-1">
                      <div className="relative">
                        <video src={url} className="w-full h-28 object-cover rounded-lg border border-border" controls />
                        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-full bg-background/80 text-[10px] font-medium text-foreground">
                          #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({ ...f, video_urls: f.video_urls.filter((_, i) => i !== idx), video_group_ids: f.video_group_ids.filter((_, i) => i !== idx) }))
                          }
                          className="absolute top-1 right-1 bg-destructive text-destructive-foreground rounded-full p-0.5"
                          aria-label="Supprimer la vidéo"
                        >
                          <X size={12} />
                        </button>
                      </div>
                      {form.variant_groups.length > 0 && (
                        <select
                          value={form.video_group_ids[idx] || ""}
                          onChange={(e) => setVideoGroup(idx, e.target.value)}
                          className="w-full h-7 text-[10px] rounded-md bg-secondary border border-border px-1 text-foreground"
                          title="Associer à un type de variante"
                        >
                          <option value="">Tous les types</option>
                          {form.variant_groups.map((g, gi) => (
                            <option key={g.client_id} value={g.client_id}>
                              {g.name?.trim() || `Type ${gi + 1}`}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {uploadingVideo ? (
                <div className="space-y-2 px-3 py-2 rounded-lg border border-primary/40 bg-card">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm text-foreground min-w-0">
                      <Loader2 size={14} className="animate-spin text-primary shrink-0" />
                      <span className="truncate">
                        {videoQueueTotal > 1
                          ? `Vidéo ${videoQueueDone + 1}/${videoQueueTotal} — ${videoCurrentName} (${videoProgress}%)`
                          : `Upload vidéo… ${videoProgress}%`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={cancelVideoUpload}
                      className="text-xs text-destructive hover:underline shrink-0"
                    >
                      Annuler
                    </button>
                  </div>
                  <Progress value={videoProgress} className="h-2" />
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <label className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border cursor-pointer hover:border-primary transition-colors">
                    <Video size={16} className="text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Ajouter des vidéos (max 120 Mo)</span>
                    <input
                      type="file"
                      accept="video/*"
                      multiple
                      className="hidden"
                      onChange={handleVideoUpload}
                      disabled={uploadingVideo}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setLibPickerOpen("video")}
                    className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-primary/30 text-primary hover:bg-primary/10 transition-colors text-sm"
                  >
                    <FolderOpen size={16} /> Bibliothèque
                  </button>
                </div>
              )}
            </div>
            {editProduct && (
              <div className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2 border-primary/30 text-primary hover:bg-primary/10"
                  onClick={() => setShowTelegramPublish(true)}
                >
                  <Send size={16} />
                  Publier sur Telegram
                </Button>
              </div>
            )}
          </div>

          {/* Espace réservé pour la barre de boutons fixe en bas de page */}
          <div className="h-24" />

          <div className="flex flex-col gap-2 fixed bottom-0 left-0 right-0 px-4 pt-4 pb-4 border-t border-primary/20 z-[60] bg-background shadow-[0_-16px_48px_rgba(0,0,0,0.6),0_-4px_16px_rgba(0,0,0,0.4)]">
            <div className="flex gap-2 w-full max-w-xs mx-auto">
              <Button variant="outline" onClick={() => exitForm(editProduct?.id)} className="flex-1 shadow-lg shadow-black/30">
                Annuler
              </Button>
              <Button disabled={!form.name.trim() || uploading || uploadingVideo || saving} onClick={handleSave} className="flex-1 shadow-lg shadow-primary/30">
                {saving ? "En cours..." : editProduct ? "Enregistrer" : "Créer"}
              </Button>
            </div>
          </div>

        </div>
      )}


      <MediaLibraryPicker
        open={libPickerOpen !== null}
        onClose={() => setLibPickerOpen(null)}
        accept={libPickerOpen ?? "all"}
        multiple
        max={10}
        onSelect={handleLibrarySelect}
      />

      <ProductStatsDialog
        open={showStats}
        onOpenChange={(v) => { setShowStats(v); if (!v) setStatsData(null); }}
        productName={editProduct?.name || ""}
        loading={statsLoading}
        stats={statsData}
      />

      {editProduct && (
        <TelegramPublishDialog
          open={showTelegramPublish}
          onOpenChange={setShowTelegramPublish}
          product={{
            id: editProduct.id,
            name: editProduct.name,
            description: editProduct.description,
            price: editProduct.price,
            image_url: editProduct.image_url,
            variants: editProduct.variants || [],
          }}
        />
      )}

      {!showModal && (<div className="space-y-2" ref={listRef}>
        {filteredProducts.map((p, i) => (
          <div
            key={p.id}
            data-drag-item
            data-product-id={p.id}
            onDragOver={(e) => handleDragOver(e, i)}
            onDrop={() => handleDrop(i)}
            onDragEnd={handleDragEnd}
            className={`p-3 rounded-xl bg-card card-neon-border flex items-center gap-3 transition-all ${
              dragIndex === i ? "opacity-50 scale-95" : ""
            } ${overIndex === i && dragIndex !== i ? "ring-2 ring-primary" : ""}`}
          >
                          <div
                draggable
                onDragStart={() => handleDragStart(i)}
                onTouchStart={(e) => handleTouchStart(e, i)}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                className="shrink-0 cursor-grab active:cursor-grabbing touch-none text-muted-foreground hover:text-foreground"
              >
                <GripVertical size={18} />
              </div>
            {p.image_url ? (
              <img src={p.image_url} alt={p.name} className="w-12 h-12 rounded-lg object-cover shrink-0 pointer-events-auto" />
            ) : (
              <div className="w-12 h-12 rounded-lg bg-secondary flex items-center justify-center shrink-0">
                <Package size={18} className="text-muted-foreground" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground truncate">{p.name}</p>
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-xs text-primary font-semibold">{p.price.toFixed(2)} €</p>
                {apiSources[p.id] && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
                    <Plug size={9} />
                    API · {apiSources[p.id].label}
                  </span>
                )}
              </div>
            </div>

            {!false ? (
              <div className="flex gap-1 shrink-0">
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(p)}>
                  <Edit2 size={14} />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleDuplicate(p)}>
                  <Copy size={14} />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleDelete(p.id, p.name)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            ) : (
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => openEdit(p)}>
                <Edit2 size={14} />
              </Button>
            )}
          </div>
        ))}
        {filteredProducts.length === 0 && (
          <p className="text-muted-foreground text-center text-sm py-8">{searchQuery ? "Aucun résultat" : "Aucun produit"}</p>
        )}

        {/* Bloc de fond flouté en fin de page pour cacher le contenu derrière la barre flottante */}
        <div className="h-16 bg-gradient-to-t from-background via-background to-background/60 backdrop-blur-xl" />
      </div>)}
    </div>
  );
};

export default AdminProductsSection;
