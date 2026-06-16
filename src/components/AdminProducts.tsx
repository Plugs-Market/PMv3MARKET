import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useShopData } from "@/hooks/useShopData";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Store, ArrowLeft, Package, FolderTree, Boxes, Star } from "lucide-react";
import { toast } from "sonner";
import AdminProductsSection from "@/components/AdminProductsSection";
import AdminStocks from "@/components/AdminStocks";
import AdminReviews from "@/components/AdminReviews";
import { CategoriesSection } from "@/components/AdminShop";
import DraggableWidgetGrid, { WidgetItem } from "@/components/DraggableWidgetGrid";
import { scrollToPageTop } from "@/lib/scroll";

const AdminProducts = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const { categories, products, loading, refetch } = useShopData();
  const [activeSection, setActiveSection] = useState<"home" | "products" | "categories" | "stocks" | "reviews">("home");
  const [productFormActive, setProductFormActive] = useState<null | { mode: "add" | "edit"; productName?: string }>(null);

  if (user?.grade !== "Admin") return null;

  const callAdmin = async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-shop", {
      body: { action, session_token: token, ...extra },
    });
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      return false;
    }
    return true;
  };

  const goToSection = (section: typeof activeSection) => {
    setActiveSection(section);
    scrollToPageTop();
  };

  const goBackToHome = () => goToSection("home");

  const productWidgets: WidgetItem[] = [
    { id: "products", label: "Produits", description: "Gérer les produits du catalogue", icon: Package, onClick: () => goToSection("products") },
    { id: "categories", label: "Menus", description: "Gérer les menus & sous-catégories", icon: FolderTree, onClick: () => goToSection("categories") },
    { id: "stocks", label: "Stocks", description: "Gérer les stocks des produits", icon: Boxes, onClick: () => goToSection("stocks") },
    { id: "reviews", label: "Avis", description: "Modérer les avis clients", icon: Star, onClick: () => goToSection("reviews") },
  ];

  if (activeSection === "home") {
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Store className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">Gestion Produits</h2>
        </div>
        <DraggableWidgetGrid items={productWidgets} storageKey="admin_products_order" />
      </div>
    );
  }

  if (activeSection === "stocks") {
    return <AdminStocks onBack={goBackToHome} />;
  }

  const hideHeader = activeSection === "products" && productFormActive !== null;

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      {!hideHeader && (
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={goBackToHome} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <Store className="text-primary" size={24} />
          <h2 className="font-display text-xl font-bold neon-text">
            {activeSection === "products" && "Produits"}
            {activeSection === "categories" && "Menus"}
            {activeSection === "reviews" && "Avis"}
          </h2>
        </div>
      )}

      {loading ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : activeSection === "products" ? (
        <AdminProductsSection products={products} categories={categories} onRefetch={refetch} onFormStateChange={setProductFormActive} />
      ) : activeSection === "categories" ? (
        <CategoriesSection
          categories={categories}
          onAdd={async (name) => { if (await callAdmin("add_category", { name })) { toast.success("Menu ajouté"); refetch(); } }}
          onRename={async (id, name) => { if (await callAdmin("rename_category", { id, name })) { toast.success("Menu renommé"); refetch(); } }}
          onDelete={async (id) => { if (await callAdmin("delete_category", { id })) { toast.success("Menu supprimé"); refetch(); } }}
          onAddSub={async (category_id, name) => { if (await callAdmin("add_subcategory", { category_id, name })) { toast.success("Sous-catégorie ajoutée"); refetch(); } }}
          onDeleteSub={async (id) => { if (await callAdmin("delete_subcategory", { id })) { toast.success("Sous-catégorie supprimée"); refetch(); } }}
          onReorderCats={async (ids) => { if (await callAdmin("reorder_categories", { category_ids: ids })) { toast.success("Ordre mis à jour"); refetch(); } else { throw new Error("reorder failed"); } }}
          onReorderSubs={async (ids) => { if (await callAdmin("reorder_subcategories", { subcategory_ids: ids })) { toast.success("Ordre mis à jour"); refetch(); } else { throw new Error("reorder failed"); } }}
          onSetShipping={async (category_id, shipping_method_ids) => { if (await callAdmin("set_category_shipping", { category_id, shipping_method_ids })) { toast.success("Modes d'envoi mis à jour"); refetch(); } }}
        />
      ) : activeSection === "reviews" ? (
        <AdminReviews />
      ) : null}
    </div>
  );
};

export default AdminProducts;
