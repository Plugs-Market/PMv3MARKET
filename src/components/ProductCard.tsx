import { useNavigate } from "react-router-dom";
import { DBProduct } from "@/hooks/useShopData";
import { Package, MapPin, Truck, Key, Wrench, RefreshCw, Eye } from "lucide-react";
import { parseBBCode } from "@/lib/bbcode";

const PRODUCT_TYPE_CONFIG: Record<string, { label: string; icon: typeof Package; color: string }> = {
  "MEET-UP": { label: "Meet-up", icon: MapPin, color: "bg-green-500/15 text-green-400 border-green-500/30" },
  "ENVOIE POSTAL": { label: "Postal", icon: Truck, color: "bg-blue-500/15 text-blue-400 border-blue-500/30" },
  "DIGITAL KEYS": { label: "Digital", icon: Key, color: "bg-purple-500/15 text-purple-400 border-purple-500/30" },
  "SERVICES": { label: "Service", icon: Wrench, color: "bg-orange-500/15 text-orange-400 border-orange-500/30" },
  "ABONNEMENTS": { label: "Abo", icon: RefreshCw, color: "bg-pink-500/15 text-pink-400 border-pink-500/30" },
  "VITRINE": { label: "Vitrine", icon: Eye, color: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};

interface ProductCardProps {
  product: DBProduct;
  index: number;
  compact?: boolean;
}

const ProductCard = ({ product, index, compact }: ProductCardProps) => {
  const navigate = useNavigate();

  const goToProduct = () => navigate(`/product/${product.id}`);

  const groupMap = new Map((product.variant_groups || []).map((g) => [g.id, g.name?.trim() || ""]));
  const labelOf = (v: typeof product.variants[number]) => {
    const gname = v.group_id ? groupMap.get(v.group_id) || "" : "";
    return gname ? `${gname} — ${v.label}` : v.label;
  };

  return (
    <div
      className={`card-neon-border rounded-xl overflow-hidden bg-card animate-fade-in hover:neon-glow transition-shadow duration-300 h-full ${compact ? "flex flex-col" : "flex flex-row sm:flex-col"}`}
      style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
    >
      <div
        className={`relative overflow-hidden cursor-pointer ${compact ? "w-full aspect-square" : "w-[130px] min-w-[130px] sm:w-full sm:min-w-0 aspect-square"}`}
        onClick={goToProduct}
      >
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            loading={index < 4 ? "eager" : "lazy"}
            decoding="async"
            // @ts-ignore - fetchpriority is valid HTML attribute
            fetchpriority={index < 2 ? "high" : "low"}
            className="w-full h-full object-cover transition-transform duration-500 hover:scale-110"
          />
        ) : (
          <div className="w-full h-full bg-secondary flex items-center justify-center">
            <Package size={32} className="text-muted-foreground" />
          </div>
        )}
        {product.product_type && (() => {
          const types = product.product_type.split(",").map((t) => t.trim()).filter((t) => PRODUCT_TYPE_CONFIG[t]);
          if (types.length === 0) return null;
          return (
            <div className="absolute top-2 left-2 flex flex-wrap gap-1 max-w-[calc(100%-1rem)]">
              {types.map((type) => {
                const cfg = PRODUCT_TYPE_CONFIG[type];
                const Icon = cfg.icon;
                return (
                  <span key={type} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border backdrop-blur-sm ${cfg.color}`}>
                    <Icon size={10} />
                    {cfg.label}
                  </span>
                );
              })}
            </div>
          );
        })()}
      </div>
      <div className="p-3 flex flex-col flex-1 min-w-0 gap-2">
        <h3
          className="font-display font-semibold text-xs sm:text-sm text-foreground truncate cursor-pointer hover:text-primary transition-colors"
          onClick={goToProduct}
        >
          {product.name}
        </h3>
        <div
          className="text-[10px] text-muted-foreground line-clamp-2 min-h-[28px]"
          dangerouslySetInnerHTML={{ __html: product.description ? parseBBCode(product.description) : "" }}
        />
        <div className="flex flex-col gap-1 min-h-[58px]">
          {product.variants.length > 0 ? (
            <>
              {product.variants.slice(0, 2).map((v, i) => (
                <button key={i} onClick={goToProduct} className="w-full h-[26px] px-3 rounded-full text-[10px] font-semibold text-primary border border-primary/30 bg-primary/5 hover:bg-primary/15 transition-colors flex items-center justify-between gap-1">
                  <span className="truncate text-left">{labelOf(v)}</span>
                  <span className="shrink-0">{v.price.toFixed(2)} €</span>
                </button>
              ))}
              {product.variants.length === 1 && <div className="h-[26px]" aria-hidden />}
            </>
          ) : (
            <>
              <div className="card-neon-border rounded-full px-2.5 h-[26px] flex items-center justify-center text-[10px] text-primary">
                <span className="font-bold">{product.price.toFixed(2)} €</span>
              </div>
              <div className="h-[26px]" aria-hidden />
            </>
          )}
        </div>
        <button
          onClick={goToProduct}
          className="mt-auto w-full h-[24px] rounded-full text-[9px] font-semibold text-primary border border-primary/30 bg-primary/5 hover:bg-primary/15 transition-colors text-center flex items-center justify-center"
        >
          {product.variants.length > 2 ? `Voir tous les prix (${product.variants.length})` : "Voir le produit"}
        </button>
      </div>
    </div>
  );
};

export default ProductCard;
