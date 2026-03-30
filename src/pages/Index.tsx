import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import HeroBanner from "@/components/HeroBanner";
import CategoryFilter from "@/components/CategoryFilter";
import ProductCard from "@/components/ProductCard";
import BottomNav from "@/components/BottomNav";
import FAQSection from "@/components/FAQSection";
import ContactSection from "@/components/ContactSection";
import ProfileSection from "@/components/ProfileSection";
import AllReviews from "@/components/AllReviews";
import { useShopData } from "@/hooks/useShopData";

type Tab = "menu" | "reviews" | "faq" | "contact";

const Index = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get("tab") as Tab) || "menu";
  const initialOrders = searchParams.get("orders") === "1";

  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState("");
  const [showAdmin, setShowAdmin] = useState(false);
  const [visitedTabs, setVisitedTabs] = useState<Set<Tab>>(new Set(["menu", initialTab]));
  const [openOrders, setOpenOrders] = useState(initialOrders);

  // Clear query params after reading them
  useEffect(() => {
    if (searchParams.has("tab") || searchParams.has("orders")) {
      setSearchParams({}, { replace: true });
    }
  }, []);

  const { categories, products, loading, refetch } = useShopData();

  const filteredProducts = useMemo(() => {
    return products
      .filter((p) => {
        if (selectedCategoryId && !p.category_ids.includes(selectedCategoryId)) return false;
        if (selectedSubcategoryId && !p.subcategory_ids.includes(selectedSubcategoryId)) return false;
        return true;
      })
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }, [products, selectedCategoryId, selectedSubcategoryId]);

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

      {/* Keep visited tabs mounted but hidden to preserve state and avoid re-fetching */}
      <div style={{ display: activeTab === "menu" ? "block" : "none" }}>
        <CategoryFilter
          categories={categories}
          selectedCategoryId={selectedCategoryId}
          selectedSubcategoryId={selectedSubcategoryId}
          onCategoryChange={(id) => {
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
            <span className="text-primary text-sm font-semibold">
              {filteredProducts.length} résultats
            </span>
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
