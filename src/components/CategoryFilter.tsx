import { DBCategory } from "@/hooks/useShopData";
import { ChevronDown, FolderTree, Layers } from "lucide-react";

interface CategoryFilterProps {
  categories: DBCategory[];
  selectedCategoryId: string;
  selectedSubcategoryId: string;
  onCategoryChange: (id: string) => void;
  onSubcategoryChange: (id: string) => void;
}

const Pill = ({
  value,
  onChange,
  children,
  icon,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
  icon: React.ReactNode;
  disabled?: boolean;
}) => (
  <div className="relative flex-1 min-w-0">
    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-primary">
      {icon}
    </span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      className="w-full h-9 rounded-full bg-card/85 backdrop-blur-xl border border-primary/20 pl-7 pr-6 text-foreground text-[16px] sm:text-[11px] font-medium appearance-none cursor-pointer focus:outline-hidden focus:border-primary/50 transition-all shadow-[0_0_12px_-3px_hsl(var(--primary)/0.15)] truncate disabled:opacity-40 disabled:cursor-not-allowed"
    >
      {children}
    </select>
    <ChevronDown size={10} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
  </div>
);

const CategoryFilter = ({
  categories,
  selectedCategoryId,
  selectedSubcategoryId,
  onCategoryChange,
  onSubcategoryChange,
}: CategoryFilterProps) => {
  const activeCategory = categories.find((c) => c.id === selectedCategoryId);

  return (
    <div className="px-4 pt-1 pb-2 flex gap-2">
      <Pill
        value={selectedCategoryId}
        onChange={(v) => {
          onCategoryChange(v);
          onSubcategoryChange("");
        }}
        icon={<FolderTree size={12} />}
      >
        <option value="">📁 Menus</option>
        {categories.map((cat) => (
          <option key={cat.id} value={cat.id}>{cat.name}</option>
        ))}
      </Pill>

      <Pill
        value={selectedSubcategoryId}
        onChange={onSubcategoryChange}
        icon={<Layers size={12} />}
        disabled={!activeCategory}
      >
        <option value="">📂 Catégories</option>
        {activeCategory?.subcategories.map((sub) => (
          <option key={sub.id} value={sub.id}>{sub.name}</option>
        ))}
      </Pill>
    </div>
  );
};

export default CategoryFilter;
