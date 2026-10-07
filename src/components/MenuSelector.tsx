import { useState } from "react";
import { DBCategory } from "@/hooks/useShopData";
import { DBProduct } from "@/hooks/useShopData";
import { Layers, LogIn, UserPlus, User } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import AuthModal from "@/components/AuthModal";
import CachedImage from "@/components/CachedImage";
import { categoryIconUrl } from "@/lib/supabaseImage";
import { warmCacheMany } from "@/lib/mediaCache";
import { preloadIntoHttpCache } from "@/lib/telegramCacheMode";
import { useEffect as useEffectIcons } from "react";

const DEFAULT_EMOJIS = ["🔥", "💎", "🌿", "⚡", "🎯", "🚀", "✨", "🏆"];

interface MenuSelectorProps {
  categories: DBCategory[];
  products: DBProduct[];
  onSelect: (categoryId: string) => void;
}

const MenuSelector = ({ categories, products, onSelect }: MenuSelectorProps) => {
  const sorted = [...categories].sort((a, b) => a.sort_order - b.sort_order);
  const iconKey = sorted.map((c) => c.image_url || "").join("|");
  useEffectIcons(() => {
    preloadIntoHttpCache(sorted.slice(0, 8).map((c) => (c.image_url ? categoryIconUrl(c.image_url, 160) : null)));
    warmCacheMany(sorted.map((c) => (c.image_url ? categoryIconUrl(c.image_url, 160) : null)), 600);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iconKey]);
  const { user } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  const [authView, setAuthView] = useState<"login" | "register">("login");

  const productCountMap = new Map<string, number>();
  for (const p of products) {
    for (const catId of p.category_ids) {
      productCountMap.set(catId, (productCountMap.get(catId) || 0) + 1);
    }
  }

  return (
    <div className="px-4 py-6">
      <div className="text-center mb-6">
        <h2 className="font-display text-xl font-bold neon-text mb-1">
          Explorez nos Menus
        </h2>
        <p className="text-sm text-muted-foreground">
          Choisissez une catégorie pour commencer
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {sorted.map((cat, i) => {
          const emoji = cat.icon || DEFAULT_EMOJIS[i % DEFAULT_EMOJIS.length];
          const count = productCountMap.get(cat.id) || 0;
          const desc = cat.description || (count > 0 ? `${count} produit${count > 1 ? "s" : ""}` : "Voir les produits");
          return (
            <button
              key={cat.id}
              onClick={() => onSelect(cat.id)}
              className="group relative p-5 rounded-2xl bg-gradient-to-br from-card to-card/80 card-neon-border flex flex-col gap-2.5 text-left transition-all duration-300 hover:scale-[1.03] hover:neon-glow animate-fade-in overflow-hidden"
              style={{ animationDelay: `${i * 100}ms` }}
            >
              <div className="absolute top-0 right-0 w-20 h-20 bg-primary/5 rounded-bl-[40px] transition-all duration-300 group-hover:bg-primary/10" />
              <div className="relative w-11 h-11 rounded-xl bg-gradient-to-br from-primary/25 to-primary/10 flex items-center justify-center text-xl shadow-xs overflow-hidden">
                {cat.image_url ? (
                  <CachedImage
                    src={categoryIconUrl(cat.image_url, 160)}
                    fallbackSrc={cat.image_url}
                    alt={cat.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  emoji
                )}
              </div>
              <span className="text-sm font-bold text-foreground leading-tight">
                {cat.name}
              </span>
              <span className="text-[11px] text-muted-foreground leading-snug">
                {desc}
              </span>
            </button>
          );
        })}

        <button
          onClick={() => onSelect("__all__")}
          className="group relative p-5 rounded-2xl bg-gradient-to-br from-primary/10 to-primary/5 border border-primary/30 flex flex-col gap-2.5 text-left transition-all duration-300 hover:scale-[1.03] hover:neon-glow animate-fade-in overflow-hidden"
          style={{ animationDelay: `${sorted.length * 100}ms` }}
        >
          <div className="absolute top-0 right-0 w-20 h-20 bg-primary/5 rounded-bl-[40px] transition-all duration-300 group-hover:bg-primary/10" />
          <div className="relative w-11 h-11 rounded-xl bg-gradient-to-br from-primary/30 to-primary/15 flex items-center justify-center shadow-xs">
            <Layers size={20} className="text-primary" />
          </div>
          <span className="text-sm font-bold text-primary leading-tight">
            Tous les Menus
          </span>
          <span className="text-[11px] text-muted-foreground leading-snug">
            {products.length} produit{products.length > 1 ? "s" : ""} au total
          </span>
        </button>
      </div>

      {!user && (
        <div className="mt-6 p-5 rounded-2xl bg-card card-neon-border animate-fade-in">
          <div className="flex flex-col items-center gap-4">
            <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center">
              <User className="text-muted-foreground" size={28} />
            </div>
            <p className="text-muted-foreground text-center text-sm">
              Connectez-vous pour accéder à votre profil
            </p>
            <div className="flex gap-3 w-full max-w-xs">
              <Button
                className="flex-1 gap-2"
                variant="default"
                onClick={() => { setAuthView("login"); setAuthOpen(true); }}
              >
                <LogIn size={18} />
                Connexion
              </Button>
              <Button
                className="flex-1 gap-2"
                variant="outline"
                onClick={() => { setAuthView("register"); setAuthOpen(true); }}
              >
                <UserPlus size={18} />
                Inscription
              </Button>
            </div>
          </div>
          <AuthModal open={authOpen} onOpenChange={setAuthOpen} defaultView={authView} />
        </div>
      )}
    </div>
  );
};

export default MenuSelector;
