import { useMemo, useState } from "react";
import { Plus, Trash2, ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useShopData } from "@/hooks/useShopData";

/** Sélecteur de catégories (bloc Catégories + sections produits). */
export const CategorySelector = ({
  selected,
  onChange,
  label = "Catégories affichées",
  disabled = false,
}: { selected: string[]; onChange: (v: string[]) => void; label?: string; disabled?: boolean }) => {
  const { categories } = useShopData();
  const all = selected.length === 0;
  const sorted = categories.slice().sort((a, b) => a.sort_order - b.sort_order);

  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  return (
    <div className={`space-y-2 pt-2 border-t border-border/50 ${disabled ? "opacity-50 pointer-events-none" : ""}`}>
      <Label className="text-[11px]">{label}</Label>
      <div className="flex gap-2">
        <Button size="sm" variant={all ? "default" : "outline"} onClick={() => onChange([])}>
          Toutes
        </Button>
        <Button
          size="sm"
          variant={!all ? "default" : "outline"}
          onClick={() => { if (all && sorted[0]) onChange([sorted[0].id]); }}
        >
          Sélection
        </Button>
      </div>
      {!all && (
        <div className="max-h-48 overflow-y-auto rounded-lg border border-border/50 divide-y divide-border/40">
          {sorted.length === 0 && (
            <p className="text-[11px] text-muted-foreground p-2">Aucune catégorie disponible.</p>
          )}
          {sorted.map((cat) => (
            <label key={cat.id} className="flex items-center gap-2 p-2 text-xs cursor-pointer hover:bg-muted/40">
              <input
                type="checkbox"
                className="accent-primary"
                checked={selected.includes(cat.id)}
                onChange={() => toggle(cat.id)}
              />
              <span className="truncate">{cat.name}</span>
            </label>
          ))}
        </div>
      )}
      <p className="text-[10px] text-muted-foreground">
        {disabled
          ? "Ignoré : une sélection manuelle de produits est active."
          : all ? "Toutes les catégories seront affichées." : `${selected.length} catégorie(s) sélectionnée(s).`}
      </p>
    </div>
  );
};

/** Sélection manuelle de produits (recherche, ajout, retrait, ordre). */
export const ProductSelector = ({ selected, onChange }: { selected: string[]; onChange: (v: string[]) => void }) => {
  const { products } = useShopData();
  const [search, setSearch] = useState("");

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => p.is_active !== false && !selected.includes(p.id) && p.name.toLowerCase().includes(q))
      .slice(0, 20);
  }, [products, search, selected]);

  const move = (index: number, dir: -1 | 1) => {
    const next = [...selected];
    const t = index + dir;
    if (t < 0 || t >= next.length) return;
    [next[index], next[t]] = [next[t], next[index]];
    onChange(next);
  };

  return (
    <div className="space-y-2 pt-2 border-t border-border/50">
      <Label className="text-[11px]">Produits spécifiques (prioritaire)</Label>
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Rechercher un produit…"
        className="h-8 text-xs"
      />
      {search.trim() && (
        <div className="max-h-40 overflow-y-auto rounded-lg border border-border/50 divide-y divide-border/40">
          {results.length === 0 ? (
            <p className="text-[11px] text-muted-foreground p-2">Aucun produit trouvé.</p>
          ) : (
            results.map((p) => (
              <button
                key={p.id}
                onClick={() => { onChange([...selected, p.id]); setSearch(""); }}
                className="w-full flex items-center gap-2 p-2 text-xs text-left hover:bg-muted/40"
              >
                <Plus size={12} className="text-primary shrink-0" />
                <span className="truncate">{p.name}</span>
              </button>
            ))
          )}
        </div>
      )}
      {selected.length > 0 && (
        <div className="rounded-lg border border-border/50 divide-y divide-border/40">
          {selected.map((id, i) => (
            <div key={id} className="flex items-center gap-2 p-2 text-xs">
              <span className="text-muted-foreground w-4 shrink-0">{i + 1}</span>
              <span className="truncate flex-1">{byId.get(id)?.name ?? "Produit introuvable"}</span>
              <Button size="icon" variant="ghost" className="h-6 w-6" disabled={i === 0} onClick={() => move(i, -1)}>
                <ChevronUp size={12} />
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6" disabled={i === selected.length - 1} onClick={() => move(i, 1)}>
                <ChevronDown size={12} />
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive"
                onClick={() => onChange(selected.filter((x) => x !== id))}>
                <Trash2 size={12} />
              </Button>
            </div>
          ))}
        </div>
      )}
      <p className="text-[10px] text-muted-foreground">
        {selected.length === 0
          ? "Aucun produit sélectionné : la section reste automatique."
          : `${selected.length} produit(s) affiché(s) dans cet ordre.`}
      </p>
    </div>
  );
};
