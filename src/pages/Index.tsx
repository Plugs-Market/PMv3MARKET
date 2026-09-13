import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { LayoutGrid, List, ShoppingCart, Search, X } from "lucide-react";
import { useSearchParams, useNavigate } from "@/lib/router-compat";
import HeroBanner from "@/components/HeroBanner";
import CategoryFilter from "@/components/CategoryFilter";
import FiltersPopup, { SortOption } from "@/components/FiltersPopup";
import MenuSelector from "@/components/MenuSelector";
import ProductCard from "@/components/ProductCard";
import BottomNav from "@/components/BottomNav";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import HomePageLayout from "@/components/HomePageLayout";

import ContactSection from "@/components/ContactSection";
import ProfileSection from "@/components/ProfileSection";
import AllReviews from "@/components/AllReviews";
import { useShopData } from "@/hooks/useShopData";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";
import { supabase } from "@/integrations/supabase/client";
import { scrollToPageTop } from "@/lib/scroll";
import { useSubdomain } from "@/lib/subdomains/SubdomainContext";

type Tab = "menu" | "reviews" | "faq" | "contact";

const Index = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get("tab") as Tab) || "menu";
  const initialOrders = searchParams.get("orders") === "1";
  const initialTicketOrderId = searchParams.get("ticket");
  const initialAdminSection = searchParams.get("admin");
  const { user, savePreferredMenu } = useAuth();
  const navigate = useNavigate();
  const { count: cartCount } = useCart();

  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const [selectedCategoryId, setSelectedCategoryId] = useState(() => {
    try {
      const saved = localStorage.getItem("selected_category_id");
      if (saved) return saved;
    } catch {}
    return user?.preferred_menu_id || "";
  });
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState(() => {
    try {
      return localStorage.getItem("selected_subcategory_id") || "";
    } catch { return ""; }
  });
  const [showAdmin, setShowAdmin] = useState(false);
  const [adminTicketOrderId, setAdminTicketOrderId] = useState<string | null>(
    initialAdminSection === "tickets" ? initialTicketOrderId : null,
  );
  const [visitedTabs, setVisitedTabs] = useState<Set<Tab>>(new Set(["menu", initialTab]));
  const [openOrders, setOpenOrders] = useState(initialOrders);
  const [openTicketOrderId, setOpenTicketOrderId] = useState<string | null>(initialTicketOrderId);
  const [showFilters, setShowFilters] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>("default");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  // Sous-domaine dédié à un menu : le catalogue s'ouvre directement dessus.
  const subdomain = useSubdomain();
  useEffect(() => {
    if (subdomain?.mode === "menu" && subdomain.target_menu_id) {
      setSelectedCategoryId(subdomain.target_menu_id);
      setSelectedSubcategoryId("");
    }
  }, [subdomain]);

  useEffect(() => {
    try {
      const userExplicit = localStorage.getItem("product_view_mode_user_set");
      if (userExplicit === "true") {
        const saved = localStorage.getItem("product_view_mode") as "list" | "grid" | null;
        if (saved) {
          setViewMode(saved);
          return;
        }
      }
      const raw = localStorage.getItem("site_settings_cache");
      if (raw) {
        const c = JSON.parse(raw);
        if (c.default_view_mode === "grid" || c.default_view_mode === "list") setViewMode(c.default_view_mode);
      }
    } catch {}
  }, []);
  // Lu apres hydratation uniquement : le serveur n'a pas acces au localStorage,
  // l'initialiser ici provoquerait un mismatch d'hydratation.
  const [homeLayout, setHomeLayout] = useState<"catalog" | "home_page" | null>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("site_settings_cache");
      if (raw) {
        const c = JSON.parse(raw);
        if (c.home_layout === "home_page" || c.home_layout === "catalog") {
          setHomeLayout((prev) => prev ?? c.home_layout);
        }
      }
    } catch {}
  }, []);
  const [homeLandingDismissed, setHomeLandingDismissed] = useState(false);


  // Clear query params after reading them
  useEffect(() => {
    if (searchParams.has("tab") || searchParams.has("orders") || searchParams.has("ticket") || searchParams.has("admin")) {
      setSearchParams({}, { replace: true });
    }
  }, []);

  // Sync default view mode from admin settings if user hasn't explicitly chosen.
  // Priorite cache local : on ne setState que si la valeur differe vraiment (evite le flash).
  useEffect(() => {
    const userExplicit = localStorage.getItem("product_view_mode_user_set") === "true";



    const apply = (data: any) => {
      const mode = data?.default_view_mode;
      const layout = data?.home_layout;
      try {
        const raw = localStorage.getItem("site_settings_cache");
        const cached = raw ? JSON.parse(raw) : {};
        const patch: Record<string, unknown> = { ...cached };
        if (mode === "grid" || mode === "list") patch.default_view_mode = mode;
        if (layout === "home_page" || layout === "catalog") patch.home_layout = layout;
        localStorage.setItem("site_settings_cache", JSON.stringify(patch));
      } catch {}
      if (!userExplicit && (mode === "grid" || mode === "list")) {
        setViewMode((prev) => (prev === mode ? prev : mode));
      }
      const nextLayout: "home_page" | "catalog" =
        layout === "home_page" || layout === "catalog" ? layout : "catalog";
      setHomeLayout((prev) => (prev === nextLayout ? prev : nextLayout));
      if (nextLayout === "home_page") {
        setSelectedCategoryId((prev) => (prev === "__all__" && !homeLandingDismissed ? "" : prev));
      }

    };

    const fetchFromClient = () =>
      supabase
        .from("site_settings")
        .select("default_view_mode, home_layout")
        .eq("id", 1)
        .maybeSingle()
        .then(({ data }) => apply(data));
    // Reuse the in-flight request fired from index.html
    const inflight = (window as any).__siteSettingsPromise__;
    if (inflight && typeof inflight.then === "function") {
      inflight
        .then((data: any) => {
          if (data) apply(data);
          if (!data || (data.home_layout !== "home_page" && data.home_layout !== "catalog")) fetchFromClient();
        })
        .catch(() => { fetchFromClient(); });
      return;
    }
    fetchFromClient();
  }, []);

  // Sync preferred menu when user changes (login/logout) — only si rien n'est déjà sauvegardé
  useEffect(() => {
    try {
      const saved = localStorage.getItem("selected_category_id");
      if (saved) return;
    } catch {}
    if (user?.preferred_menu_id && !selectedCategoryId) {
      setSelectedCategoryId(user.preferred_menu_id);
    }
  }, [user?.preferred_menu_id]);

  // Persist filter choices
  useEffect(() => {
    try {
      if (selectedCategoryId) localStorage.setItem("selected_category_id", selectedCategoryId);
      else localStorage.removeItem("selected_category_id");
    } catch {}
  }, [selectedCategoryId]);

  useEffect(() => {
    try {
      if (selectedSubcategoryId) localStorage.setItem("selected_subcategory_id", selectedSubcategoryId);
      else localStorage.removeItem("selected_subcategory_id");
    } catch {}
  }, [selectedSubcategoryId]);

  const { categories, products, loading, fresh, refetch } = useShopData();
  const shopReady = !loading && fresh;

  const effectiveCategoryId = selectedCategoryId === "__all__" ? "" : selectedCategoryId;

  const isAdmin = user?.grade === "Admin";
  const noMenuFilter = !selectedCategoryId && !selectedSubcategoryId;

  const promoDiscountOf = (p: typeof products[number]): number => {
    const v = p.variants.find(
      (x) => x.promo_price != null && (x.promo_price as number) > 0 && (x.promo_price as number) < x.price,
    );
    if (!v) return 0;
    return Math.round(((v.price - (v.promo_price as number)) / v.price) * 100);
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let result = products
      .filter((p) => {
        if (!isAdmin && p.is_active === false) return false;
        
        if (effectiveCategoryId && !p.category_ids.includes(effectiveCategoryId)) return false;
        if (selectedSubcategoryId && !p.subcategory_ids.includes(selectedSubcategoryId)) return false;
        if (sortBy === "promo" && promoDiscountOf(p) <= 0) return false;
        if (q) {
          const inName = p.name.toLowerCase().includes(q);
          const inDesc = (p.description || "").toLowerCase().includes(q);
          if (!inName && !inDesc) return false;
        }
        return true;
      });

    if (sortBy === "alpha") {
      result = [...result].sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === "recent") {
      result = [...result].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    } else if (sortBy === "promo") {
      result = [...result].sort((a, b) => promoDiscountOf(b) - promoDiscountOf(a));
    } else {
      result = [...result].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    }

    return result;
  }, [products, effectiveCategoryId, selectedSubcategoryId, sortBy, searchQuery, isAdmin, noMenuFilter]);

  const PAGE_SIZE = 12;
  const SCROLL_KEY = "index_scroll_state";
  const restoredRef = useRef(false);
  const savedStateRef = useRef<{ scrollY: number; visibleCount: number } | null>(null);

  // Read saved state once on mount (before first render of products)
  if (savedStateRef.current === null && !restoredRef.current) {
    try {
      const raw = sessionStorage.getItem(SCROLL_KEY);
      if (raw) savedStateRef.current = JSON.parse(raw);
    } catch {}
  }

  const [visibleCount, setVisibleCount] = useState(
    savedStateRef.current?.visibleCount && savedStateRef.current.visibleCount > PAGE_SIZE
      ? savedStateRef.current.visibleCount
      : PAGE_SIZE,
  );
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const ioRef = useRef<IntersectionObserver | null>(null);

  // Reset pagination when filters/search change (skip the very first render to allow restore)
  const filtersInitRef = useRef(true);
  useEffect(() => {
    if (filtersInitRef.current) {
      filtersInitRef.current = false;
      return;
    }
    setVisibleCount(PAGE_SIZE);
  }, [effectiveCategoryId, selectedSubcategoryId, sortBy, searchQuery]);

  // Restore scroll position once products are rendered
  useEffect(() => {
    if (restoredRef.current) return;
    if (loading) return;
    if (activeTab !== "menu") return;
    const saved = savedStateRef.current;
    if (!saved) return;
    if (filteredProducts.length === 0) return;
    restoredRef.current = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.scrollTo({ top: saved.scrollY, left: 0, behavior: "auto" });
        sessionStorage.removeItem(SCROLL_KEY);
      });
    });
  }, [loading, filteredProducts.length, activeTab]);

  // Save scroll position + visibleCount before leaving to a product page
  useEffect(() => {
    const saveState = () => {
      try {
        sessionStorage.setItem(
          SCROLL_KEY,
          JSON.stringify({ scrollY: window.scrollY, visibleCount }),
        );
      } catch {}
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const link = target?.closest('a[href^="/product/"], [data-product-link]');
      if (link) saveState();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [visibleCount]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount],
  );

  // Infinite scroll via IntersectionObserver — utilise un callback ref
  // pour attacher l'observer dès que le sentinel apparaît (le sentinel est
  // dans une branche conditionnelle qui monte APRÈS le premier render).
  const totalRef = useRef(filteredProducts.length);
  useEffect(() => { totalRef.current = filteredProducts.length; }, [filteredProducts.length]);

  const sentinelCallback = useCallback((node: HTMLDivElement | null) => {
    if (ioRef.current) {
      ioRef.current.disconnect();
      ioRef.current = null;
    }
    sentinelRef.current = node;
    if (!node) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((c) => Math.min(c + PAGE_SIZE, totalRef.current));
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(node);
    ioRef.current = io;
  }, []);

  useEffect(() => () => { ioRef.current?.disconnect(); }, []);


  const handleTabChange = (tab: Tab) => {
    // Cliquer sur "Accueil" doit toujours ramener sur la page d'accueil configurée dans l'admin.
    if (tab === "menu" && homeLayout === "home_page") {
      setHomeLandingDismissed(false);
      setSelectedCategoryId("");
      setSelectedSubcategoryId("");
      setSearchQuery("");
      try {
        localStorage.removeItem("selected_category_id");
        localStorage.removeItem("selected_subcategory_id");
      } catch {}
    }
    setActiveTab(tab);
    setVisitedTabs((prev) => new Set(prev).add(tab));
    // Scroll to top on tab change (new navigation within the app)
    scrollToPageTop();
  };

  // Deep link Telegram : ouverture directe du panel admin sur un ticket / les commandes / les avis
  useEffect(() => {
    if (initialAdminSection === "reviews") {
      if (user?.grade === "Admin") {
        setShowAdmin(true);
        setOpenOrders(false);
        setOpenTicketOrderId(null);
      }
      return;
    }
    if (initialAdminSection === "orders" || initialAdminSection === "transactions") {
      if (user?.grade === "Admin") {
        setShowAdmin(true);
        setOpenOrders(false);
        setOpenTicketOrderId(null);
      } else if (user) {
        setActiveTab("contact");
        setOpenOrders(true);
      }
      return;
    }
    if (initialAdminSection !== "tickets") return;
    if (user?.grade === "Admin") {
      setShowAdmin(true);
      setOpenOrders(false);
      setOpenTicketOrderId(null);
    } else if (user) {
      // Pas admin : bascule vers le ticket côté "Mes commandes"
      setAdminTicketOrderId(null);
      setActiveTab("contact");
      setOpenOrders(true);
      setOpenTicketOrderId(initialTicketOrderId);
    }
  }, [user, initialAdminSection, initialTicketOrderId]);

  if (showAdmin) {
    return (
      <ProfileSection
        showAdminPanel={true}
        adminTicketOrderId={adminTicketOrderId}
        adminSupportSection={initialAdminSection === "orders" ? "orders" : initialAdminSection === "transactions" ? "transactions" : null}
        adminProductsSection={initialAdminSection === "reviews" ? "reviews" : null}
        onAdminBack={() => {
          setShowAdmin(false);
          setAdminTicketOrderId(null);
          refetch();
            scrollToPageTop();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <HeroBanner />


      {/* Keep visited tabs mounted but hidden to preserve state and avoid re-fetching */}
      <div style={{ display: activeTab === "menu" ? "block" : "none" }}>
        {homeLayout === null || !shopReady ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">Chargement…</div>
        ) : homeLayout === "home_page" && !homeLandingDismissed && !selectedSubcategoryId && !searchQuery ? (
          <HomePageLayout
            onViewAllProducts={() => {
              setHomeLandingDismissed(true);
              setSelectedCategoryId("__all__");
              setSelectedSubcategoryId("");
              setSortBy("default");
              savePreferredMenu("__all__");
              scrollToPageTop();
            }}
            onViewAllPromos={() => {
              setHomeLandingDismissed(true);
              setSelectedCategoryId("__all__");
              setSelectedSubcategoryId("");
              setSortBy("promo");
              savePreferredMenu("__all__");
              scrollToPageTop();
            }}
            onViewAllRecent={() => {
              setHomeLandingDismissed(true);
              setSelectedCategoryId("__all__");
              setSelectedSubcategoryId("");
              setSortBy("recent");
              savePreferredMenu("__all__");
              scrollToPageTop();
            }}
            categories={categories}
            products={products}
            loadingProducts={loading}
            onSelectCategory={(id) => {
              setHomeLandingDismissed(true);
              setSelectedCategoryId(id);
              setSelectedSubcategoryId("");
              setSortBy("default");
              savePreferredMenu(id);
            }}

          />
        ) : !selectedCategoryId ? (
          <MenuSelector
            categories={categories}
            products={products}
            onSelect={(id) => {
              setHomeLandingDismissed(true);
              const actualId = id === "__all__" ? "__all__" : id;
              setSelectedCategoryId(actualId);
              setSelectedSubcategoryId("");
              setSortBy("default");
              savePreferredMenu(actualId);
            }}

          />
        ) : (
          <>
            <div className="px-4 mb-[25px]">
              <div className="flex items-center justify-between mt-4 mb-1">
                <h2 className="font-display text-lg sm:text-xl font-bold text-foreground">
                  Produits
                </h2>
                <div className="flex items-center gap-2">
                <FiltersPopup
                  open={showFilters}
                  onOpenChange={setShowFilters}
                  categories={categories}
                  selectedCategoryId={effectiveCategoryId}
                  onCategoryChange={(id) => {
                    setSelectedCategoryId(id || "__all__");
                    setSelectedSubcategoryId("");
                  }}
                  selectedSubcategoryId={selectedSubcategoryId}
                  onSubcategoryChange={setSelectedSubcategoryId}
                  sortBy={sortBy}
                  onSortChange={setSortBy}
                  resultCount={filteredProducts.length}
                  hasActiveFilters={!!effectiveCategoryId || !!selectedSubcategoryId || sortBy !== "default"}
                />
                  <button
                    onClick={() => {
                      const next = viewMode === "list" ? "grid" : "list";
                      setViewMode(next);
                      localStorage.setItem("product_view_mode", next);
                      localStorage.setItem("product_view_mode_user_set", "true");
                    }}
                    className="p-2 rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {viewMode === "list" ? <LayoutGrid size={18} /> : <List size={18} />}
                  </button>
                  <button
                    onClick={() => navigate("/cart")}
                    className="relative p-2 rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <ShoppingCart size={18} />
                    {cartCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[9px] font-bold">
                        {cartCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              <div className="-mx-4">
                <CategoryFilter
                  categories={categories}
                  selectedCategoryId={effectiveCategoryId}
                  selectedSubcategoryId={selectedSubcategoryId}
                  onCategoryChange={(id) => {
                    setSelectedCategoryId(id || "__all__");
                    setSelectedSubcategoryId("");
                  }}
                  onSubcategoryChange={setSelectedSubcategoryId}
                />
              </div>

              <div className="relative mb-4">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  inputMode="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un produit..."
                  className="w-full h-10 pl-9 pr-9 rounded-lg border border-border bg-card text-foreground placeholder:text-muted-foreground text-sm focus:outline-hidden focus:ring-2 focus:ring-primary/40 [font-size:16px_!important]"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground"
                    aria-label="Effacer la recherche"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {loading ? (
                <p className="text-muted-foreground text-center py-12">Chargement...</p>
              ) : (
                <>
                  <div className={viewMode === "grid" ? "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3" : "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4"}>
                    {visibleProducts.map((product, i) => (
                      <ProductCard key={product.id} product={product} index={i} compact={viewMode === "grid"} />
                    ))}
                  </div>
                  {visibleCount < filteredProducts.length && (
                    <div ref={sentinelCallback} className="h-12 flex items-center justify-center text-muted-foreground text-xs">
                      Chargement…
                    </div>
                  )}
                </>
              )}

              {!loading && filteredProducts.length === 0 && (
                <div className="text-center py-12 text-muted-foreground">
                  <p className="text-lg">Aucun produit trouvé</p>
                  <p className="text-sm mt-1">Essayez de modifier vos filtres</p>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {visitedTabs.has("reviews") && (
        <div style={{ display: activeTab === "reviews" ? "block" : "none" }}>
          <AllReviews />
        </div>
      )}


      {visitedTabs.has("contact") && (
        <div style={{ display: activeTab === "contact" ? "block" : "none" }}>
          <ProfileSection
            onOpenAdmin={() => {
              setShowAdmin(true);
              scrollToPageTop();
            }}
            initialShowOrders={openOrders}
            onOrdersShown={() => setOpenOrders(false)}
            initialTicketOrderId={openTicketOrderId}
            onTicketShown={() => setOpenTicketOrderId(null)}
          />
        </div>
      )}

      {(activeTab === "menu" || activeTab === "reviews") && <ScrollToTopButton />}
      <BottomNav activeTab={activeTab} onTabChange={(t) => handleTabChange(t as Tab)} />
    </div>
  );
};

export default Index;
