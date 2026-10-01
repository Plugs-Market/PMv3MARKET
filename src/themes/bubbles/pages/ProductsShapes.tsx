import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LayoutGrid, List, ShoppingCart, Search, X } from "lucide-react";
import { useLocation, useNavigate } from "@/lib/router-compat";
import HeroBanner from "@/components/HeroBanner";
import CategoryFilter from "@/components/CategoryFilter";
import FiltersPopup, { type SortOption } from "@/components/FiltersPopup";
import ProductCard from "@/components/ProductCard";
import { useShopData } from "@/hooks/useShopData";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

const PAGE_SIZE = 12;

/** Page Produits du thème Bulles (liste par menu, recherche, filtres). */
export default function ProductsShapes() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, savePreferredMenu } = useAuth();
  const { count: cartCount } = useCart();
  const { categories, products, loading, error: shopError, refetch } = useShopData();

  const qs = new URLSearchParams(location.search.replace(/^\?+/, ""));
  const param = qs.get("category");
  const sortParam = qs.get("sort");
  const initialSort: SortOption = sortParam === "promo" || sortParam === "recent" || sortParam === "alpha" ? sortParam : "default";
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (param) return param;
    try { return localStorage.getItem("selected_category_id") || "__all__"; } catch { return "__all__"; }
  });
  const [subId, setSubId] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>(initialSort);
  const [query, setQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [visible, setVisible] = useState(PAGE_SIZE);

  useEffect(() => {
    try { if (localStorage.getItem("product_view_mode") === "grid") setViewMode("grid"); } catch {}
  }, []);

  useEffect(() => {
    if (!param) return;
    setCategoryId(param);
    setSubId("");
    setSortBy(initialSort);
  }, [param, sortParam]);

  const pickCategory = (id: string) => {
    const next = id || "__all__";
    setCategoryId(next);
    setSubId("");
    try { localStorage.setItem("selected_category_id", next); localStorage.removeItem("selected_subcategory_id"); } catch {}
    savePreferredMenu(next);
  };

  const effective = categoryId === "__all__" ? "" : categoryId;
  const isAdmin = user?.grade === "Admin";
  const subs = useMemo(() => categories.find((c) => c.id === effective)?.subcategories ?? [], [categories, effective]);

  const promoOf = (p: (typeof products)[number]) => {
    const v = p.variants.find((x) => x.promo_price != null && (x.promo_price as number) > 0 && (x.promo_price as number) < x.price);
    return v ? Math.round(((v.price - (v.promo_price as number)) / v.price) * 100) : 0;
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let r = products.filter((p) => {
      if (!isAdmin && p.is_active === false) return false;
      if (effective && !p.category_ids.includes(effective)) return false;
      if (subId && !p.subcategory_ids.includes(subId)) return false;
      if (sortBy === "promo" && promoOf(p) <= 0) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.description || "").toLowerCase().includes(q)) return false;
      return true;
    });
    if (sortBy === "alpha") r = [...r].sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === "recent") r = [...r].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    else if (sortBy === "promo") r = [...r].sort((a, b) => promoOf(b) - promoOf(a));
    else r = [...r].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    return r;
  }, [products, effective, subId, sortBy, query, isAdmin]);

  useEffect(() => setVisible(PAGE_SIZE), [effective, subId, sortBy, query]);

  const total = useRef(0);
  total.current = filtered.length;
  const io = useRef<IntersectionObserver | null>(null);
  const sentinel = useCallback((node: HTMLDivElement | null) => {
    io.current?.disconnect();
    if (!node) return;
    io.current = new IntersectionObserver((e) => {
      if (e[0]?.isIntersecting) setVisible((c) => Math.min(c + PAGE_SIZE, total.current));
    }, { rootMargin: "600px 0px" });
    io.current.observe(node);
  }, []);
  useEffect(() => () => io.current?.disconnect(), []);

  const toggleView = () => {
    const next = viewMode === "list" ? "grid" : "list";
    setViewMode(next);
    try { localStorage.setItem("product_view_mode", next); localStorage.setItem("product_view_mode_user_set", "true"); } catch {}
  };

  return (
    <div className="hs-root bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-hero-wrap"><HeroBanner /></div>

      <div className="hs-pr">
        <div className="hs-pr-head">
          <div>
            <h1 className="hs-pr-title font-display">Produits</h1>
            <p className="hs-pr-count">{filtered.length} résultat{filtered.length > 1 ? "s" : ""}</p>
          </div>
          <div className="hs-pr-actions">
            <span className="hs-pr-filterbtn">
              <FiltersPopup
                open={showFilters}
                onOpenChange={setShowFilters}
                categories={categories}
                selectedCategoryId={effective}
                onCategoryChange={pickCategory}
                selectedSubcategoryId={subId}
                onSubcategoryChange={setSubId}
                sortBy={sortBy}
                onSortChange={setSortBy}
                resultCount={filtered.length}
                hasActiveFilters={!!effective || !!subId || sortBy !== "default"}
              />
            </span>
            <button className="hs-pr-round" onClick={toggleView} aria-label="Changer l'affichage">
              {viewMode === "list" ? <LayoutGrid size={18} /> : <List size={18} />}
            </button>
            <button className="hs-pr-round" onClick={() => navigate(location.pathname === "/boutique-v2" ? "/panier-v2" : "/cart")} aria-label="Panier">
              <ShoppingCart size={18} />
              {cartCount > 0 && <span className="hs-pr-badge">{cartCount > 99 ? "99+" : cartCount}</span>}
            </button>
          </div>
        </div>

        <div className="hs-pr-filters">
          <CategoryFilter
            categories={categories}
            selectedCategoryId={effective}
            selectedSubcategoryId={subId}
            onCategoryChange={pickCategory}
            onSubcategoryChange={setSubId}
          />
        </div>

        {subs.length > 0 && (
          <div className="hs-pr-chips" role="tablist" aria-label="Sous-menus">
            <button className="hs-pr-chip" data-active={!subId} onClick={() => setSubId("")}>Tout</button>
            {subs.map((s) => (
              <button key={s.id} className="hs-pr-chip" data-active={subId === s.id} onClick={() => setSubId(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        )}

        <label className="hs-pr-search">
          <Search size={16} className="hs-pr-search-icon" />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un produit..."
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Effacer la recherche"><X size={14} /></button>
          )}
        </label>

        {loading ? (
          <p className="hs-pr-empty">Chargement...</p>
        ) : (
          <div className={`hs-pr-grid${viewMode === "grid" ? " hs-pr-grid--2" : ""}`}>
            {filtered.slice(0, visible).map((p, i) => (
              <div key={p.id} className="hs-pr-card">
                <ProductCard product={p} index={i} compact={viewMode === "grid"} />
              </div>
            ))}
          </div>
        )}
        {visible < filtered.length && <div ref={sentinel} className="hs-pr-empty">Chargement…</div>}

        {!loading && shopError && products.length === 0 ? (
          <div className="hs-pr-empty">
            <p>Boutique momentanément indisponible</p>
            <button type="button" className="hs-pr-chip" data-active onClick={() => void refetch()}>Réessayer</button>
          </div>
        ) : !loading && filtered.length === 0 && (
          <div className="hs-pr-empty"><p>Aucun produit trouvé</p><p>Essayez de modifier vos filtres</p></div>
        )}
      </div>
      <ShapesNav />
    </div>
  );
}
