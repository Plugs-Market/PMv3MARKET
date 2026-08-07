import { Settings, FolderTree, Layers, ArrowUpDown, X, RotateCcw, Plug, Store } from "lucide-react";
import { DBCategory } from "@/hooks/useShopData";

export type SortOption = "default" | "alpha" | "recent" | "promo";

interface FiltersPopupProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: DBCategory[];
  selectedCategoryId: string;
  onCategoryChange: (id: string) => void;
  selectedSubcategoryId: string;
  onSubcategoryChange: (id: string) => void;
  sortBy: SortOption;
  onSortChange: (sort: SortOption) => void;
  apiKindOptions?: { value: string; label: string }[];
  selectedApiKind?: string;
  onApiKindChange?: (kind: string) => void;
  resellerSupplierOptions?: string[];
  selectedResellerSupplier?: string;
  onResellerSupplierChange?: (label: string) => void;
  resultCount: number;
  hasActiveFilters: boolean;
}

const FiltersPopup = ({
  open,
  onOpenChange,
  categories,
  selectedCategoryId,
  onCategoryChange,
  selectedSubcategoryId,
  onSubcategoryChange,
  sortBy,
  onSortChange,
  apiKindOptions = [],
  selectedApiKind = "",
  onApiKindChange,
  resellerSupplierOptions = [],
  selectedResellerSupplier = "",
  onResellerSupplierChange,
  resultCount,
  hasActiveFilters,
}: FiltersPopupProps) => {
  const activeCategory = categories.find((c) => c.id === selectedCategoryId);

  const resetFilters = () => {
    onCategoryChange("");
    onSubcategoryChange("");
    onSortChange("default");
    onApiKindChange?.("");
    onResellerSupplierChange?.("");
  };


  return (
    <div className="flex items-center gap-2">
      <span className="text-primary text-sm font-semibold">
        {resultCount} résultats
      </span>
      <button
        onClick={() => onOpenChange(!open)}
        className={`relative h-9 w-9 rounded-full flex items-center justify-center transition-all ${
          open
            ? "bg-primary text-primary-foreground"
            : "bg-card/85 backdrop-blur-xl border border-primary/20 text-muted-foreground hover:text-foreground"
        }`}
      >
        <Settings size={16} />
        {hasActiveFilters && !open && (
          <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-primary border-2 border-background" />
        )}
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-[1100] bg-black/40 backdrop-blur-xs"
            onClick={() => onOpenChange(false)}
          />
          <div className="fixed left-4 right-4 top-1/2 -translate-y-1/2 z-[1101] max-w-sm mx-auto rounded-2xl bg-card border border-border/50 shadow-2xl p-5 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-foreground">Filtres</h3>
              <div className="flex items-center gap-2">
                {hasActiveFilters && (
                  <button
                    onClick={resetFilters}
                    className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw size={12} />
                    Réinitialiser
                  </button>
                )}
                <button
                  onClick={() => onOpenChange(false)}
                  className="h-8 w-8 rounded-full bg-muted/50 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Menu filter */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <FolderTree size={12} className="text-primary" />
                Menu
              </label>
              <select
                value={selectedCategoryId}
                onChange={(e) => {
                  onCategoryChange(e.target.value);
                  onSubcategoryChange("");
                }}
                className="w-full h-10 rounded-xl bg-background border border-border/50 px-3 text-sm text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 transition-all [font-size:16px]"
              >
                <option value="">Tous les menus</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            </div>

            {/* Subcategory filter */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <Layers size={12} className="text-primary" />
                Catégorie
              </label>
              <select
                value={selectedSubcategoryId}
                onChange={(e) => onSubcategoryChange(e.target.value)}
                disabled={!activeCategory}
                className="w-full h-10 rounded-xl bg-background border border-border/50 px-3 text-sm text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 transition-all [font-size:16px] disabled:opacity-40"
              >
                <option value="">Toutes les catégories</option>
                {activeCategory?.subcategories.map((sub) => (
                  <option key={sub.id} value={sub.id}>{sub.name}</option>
                ))}
              </select>
            </div>

            {/* API type filter */}
            {apiKindOptions.length > 0 && onApiKindChange && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Plug size={12} className="text-primary" />
                  Type d'API
                </label>
                <select
                  value={selectedApiKind}
                  onChange={(e) => onApiKindChange(e.target.value)}
                  className="w-full h-10 rounded-xl bg-background border border-border/50 px-3 text-sm text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 transition-all [font-size:16px]"
                >
                  <option value="">Toutes les sources</option>
                  {apiKindOptions.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                  <option value="none">Sans API (manuel)</option>
                </select>
              </div>
            )}

            {/* Reseller supplier filter */}
            {resellerSupplierOptions.length > 0 && onResellerSupplierChange && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Store size={12} className="text-primary" />
                  Fournisseur revendeur
                </label>
                <select
                  value={selectedResellerSupplier}
                  onChange={(e) => onResellerSupplierChange(e.target.value)}
                  className="w-full h-10 rounded-xl bg-background border border-border/50 px-3 text-sm text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 transition-all [font-size:16px]"
                >
                  <option value="">Tous les vendeurs</option>
                  {resellerSupplierOptions.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </div>
            )}



            {/* Sort */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <ArrowUpDown size={12} className="text-primary" />
                Trier par
              </label>
              <select
                value={sortBy}
                onChange={(e) => onSortChange(e.target.value as SortOption)}
                className="w-full h-10 rounded-xl bg-background border border-border/50 px-3 text-sm text-foreground appearance-none cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-primary/30 transition-all [font-size:16px]"
              >
                <option value="default">📊 Ordre par défaut</option>
                <option value="alpha">🔤 Alphabétique</option>
                <option value="recent">🕐 Plus récents</option>
                <option value="promo">🔥 Meilleures promos</option>
              </select>
            </div>

            <button
              onClick={() => onOpenChange(false)}
              className="w-full h-10 rounded-xl bg-primary text-primary-foreground font-semibold text-sm transition-all hover:opacity-90 active:scale-[0.98]"
            >
              Voir {resultCount} résultats
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default FiltersPopup;
