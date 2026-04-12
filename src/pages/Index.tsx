import { useState, useEffect, useMemo, useCallback } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { ShoppingCart } from "lucide-react";
import HeroBanner from "@/components/HeroBanner";
import CategoryFilter from "@/components/CategoryFilter";
import FiltersPopup, { SortOption } from "@/components/FiltersPopup";
import MenuSelector from "@/components/MenuSelector";
import ProductCard from "@/components/ProductCard";
import BottomNav from "@/components/BottomNav";
import FAQSection from "@/components/FAQSection";
import ContactSection from "@/components/ContactSection";
import ProfileSection from "@/components/ProfileSection";
import AllReviews from "@/components/AllReviews";
import { useShopData } from "@/hooks/useShopData";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";

type Tab = "menu" | "reviews" | "faq" | "contact";

const Index = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialTab = (searchParams.get("tab") as Tab) || "menu";
  const initialOrders = searchParams.get("orders") === "1";
  const { user, savePreferredMenu } = useAuth();
  const { count: cartCount } = useCart();

  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const [selectedCategoryId, setSelectedCategoryId] = useState(user?.preferred_menu_id || "");
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState("");
  const [showAdmin, setShowAdmin] = useState(false);
  const [visitedTabs, setVisitedTabs] = useState<Set<Tab>>(new Set(["menu", initialTab]));
  const [openOrders, setOpenOrders] = useState(initialOrders);
  const [showFilters, setShowFilters] = useState(false);
  const [cartFloating, setCartFloating] = useState(false);

  // Make cart button float after scrolling past header (~50px threshold)
  useEffect(() => {
    const onScroll = () => setCartFloating(window.scrollY > 50);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const [sortBy, setSortBy] = useState<SortOption>("default");

  // Clear query params after reading them
  useEffect(() => {
    if (searchParams.has("tab") || searchParams.has("orders")) {
      setSearchParams({}, { replace: true });
    }
  }, []);

  // Sync preferred menu when user changes (login/logout)
  useEffect(() => {
    if (user?.preferred_menu_id && !selectedCategoryId) {
      setSelectedCategoryId(user.preferred_menu_id);
    }
  }, [user?.preferred_menu_id]);

  const { categories, products, loading, refetch } = useShopData();

  const effectiveCategoryId = selectedCategoryId === "__all__" ? "" : selectedCategoryId;

  const filteredProducts = useMemo(() => {
    let result = products
      .filter((p) => {
        if (effectiveCategoryId && !p.category_ids.includes(effectiveCategoryId)) return false;
        if (selectedSubcategoryId && !p.subcategory_ids.includes(selectedSubcategoryId)) return false;
        return true;
      });

    if (sortBy === "alpha") {
      result = [...result].sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === "recent") {
      result = [...result].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    } else {
      result = [...result].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    }

    return result;
  }, [products, effectiveCategoryId, selectedSubcategoryId, sortBy]);

  const handleTabChange = (tab: Tab) => {
    setActiveTab(tab);
    setVisitedTabs((prev) => new Set(prev).add(tab));
  };

  if (showAdmin) {
    return (
      <ProfileSection
        showAdminPanel={true}
        onAdminBack={() => {
          setShowAdmin(false);
          refetch();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <HeroBanner />

      {/* Floating cart button - visible only on menu tab */}
      {user && activeTab === "menu" && (
        <div className={`flex justify-end px-4 ${cartFloating ? "fixed right-0 top-4 z-[1201] px-4" : "relative mt-2 mb-1"}`}>
          <button
            onClick={() => navigate("/cart")}
            className="w-12 h-12 rounded-full bg-card/85 backdrop-blur-xl card-neon-border neon-glow flex items-center justify-center transition-transform duration-300 active:scale-90"
          >
            <div className="relative">
              <ShoppingCart size={20} className="text-primary" />
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-2.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[9px] font-bold">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </div>
          </button>
        </div>
      )}

      {/* Keep visited tabs mounted but hidden to preserve state and avoid re-fetching */}
      <div style={{ display: activeTab === "menu" ? "block" : "none" }}>
        {!selectedCategoryId && !loading ? (
          <MenuSelector
            categories={categories}
            products={products}
            onSelect={(id) => {
              const actualId = id === "__all__" ? "__all__" : id;
              setSelectedCategoryId(actualId);
              setSelectedSubcategoryId("");
              savePreferredMenu(actualId);
            }}
          />
        ) : (
          <>
            <CategoryFilter
              categories={categories}
              selectedCategoryId={effectiveCategoryId}
              selectedSubcategoryId={selectedSubcategoryId}
              onCategoryChange={(id) => {
                if (!id) {
                  setSelectedCategoryId("");
                  setSelectedSubcategoryId("");
                  return;
                }
                setSelectedCategoryId(id);
                setSelectedSubcategoryId("");
              }}
              onSubcategoryChange={setSelectedSubcategoryId}
            />

            <div className="px-4 mb-[25px]">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-lg sm:text-xl font-bold text-foreground">
                  Produits
                </h2>
                <FiltersPopup
                  open={showFilters}
                  onOpenChange={setShowFilters}
                  categories={categories}
                  selectedCategoryId={effectiveCategoryId}
                  onCategoryChange={(id) => {
                    if (!id) {
                      setSelectedCategoryId("");
                      setSelectedSubcategoryId("");
                      return;
                    }
                    setSelectedCategoryId(id);
                    setSelectedSubcategoryId("");
                  }}
                  selectedSubcategoryId={selectedSubcategoryId}
                  onSubcategoryChange={setSelectedSubcategoryId}
                  sortBy={sortBy}
                  onSortChange={setSortBy}
                  resultCount={filteredProducts.length}
                  hasActiveFilters={!!effectiveCategoryId || !!selectedSubcategoryId || sortBy !== "default"}
                />
              </div>

              {loading ? (
                <p className="text-muted-foreground text-center py-12">Chargement...</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
                  {filteredProducts.map((product, i) => (
                    <ProductCard key={product.id} product={product} index={i} />
                  ))}
                </div>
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

      {visitedTabs.has("faq") && (
        <div style={{ display: activeTab === "faq" ? "block" : "none" }}>
          <FAQSection />
        </div>
      )}

      {visitedTabs.has("contact") && (
        <div style={{ display: activeTab === "contact" ? "block" : "none" }}>
          <ProfileSection
            onOpenAdmin={() => setShowAdmin(true)}
            initialShowOrders={openOrders}
            onOrdersShown={() => setOpenOrders(false)}
          />
        </div>
      )}

      <BottomNav activeTab={activeTab} onTabChange={handleTabChange} />
    </div>
  );
};

export default Index;
