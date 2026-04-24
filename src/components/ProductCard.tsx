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

  return (
    <div
      className={`card-neon-border rounded-xl overflow-hidden bg-card animate-fade-in hover:neon-glow transition-shadow duration-300 ${compact ? "flex flex-col" : "flex flex-row sm:flex-col"}`}
      style={{ animationDelay: `${index * 80}ms` }}
    >
      <div
        className={`relative overflow-hidden cursor-pointer ${compact ? "w-full aspect-square" : "w-[130px] min-w-[130px] sm:w-full sm:min-w-0 aspect-square"}`}
        onClick={goToProduct}
      >
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            loading="lazy"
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
      <div className="p-3 space-y-2 flex-1 min-w-0">
        <h3
          className="font-display font-semibold text-xs sm:text-sm text-foreground truncate cursor-pointer hover:text-primary transition-colors"
          onClick={goToProduct}
        >
          {product.name}
        </h3>
        {product.description && (
          <div
            className="text-[10px] text-muted-foreground line-clamp-2"
            dangerouslySetInnerHTML={{ __html: parseBBCode(product.description) }}
          />
        )}
        {product.variants.length > 0 && (
          <div className="space-y-1">
            {product.variants.slice(0, 2).map((v, i) => (
              <button key={i} onClick={goToProduct} className="w-full py-1 px-3 rounded-full text-[10px] font-semibold text-primary border border-primary/30 bg-primary/5 hover:bg-primary/15 transition-colors flex items-center justify-between gap-1">
                <span className="truncate text-left">{v.label}</span>
                <span className="shrink-0">{v.price.toFixed(2)} €</span>
              </button>
            ))}
            {product.variants.length > 2 && (
              <button onClick={goToProduct} className="w-full py-1 rounded-full text-[9px] font-semibold text-primary border border-primary/30 bg-primary/5 hover:bg-primary/15 transition-colors text-center">
                Voir tous les prix ({product.variants.length})
              </button>
            )}
          </div>
        )}
        {product.variants.length === 0 && (
          <div className="card-neon-border rounded-full px-2.5 py-1 text-center text-[10px] text-primary">
            <span className="font-bold">{product.price.toFixed(2)} €</span>
          </div>
        )}
        {product.variants.length <= 2 && (
          <button onClick={goToProduct} className="w-full py-1 rounded-full text-[9px] font-semibold text-primary border border-primary/30 bg-primary/5 hover:bg-primary/15 transition-colors text-center">
            Voir le produit
          </button>
        )}
      </div>
    </div>
  );
};

export default ProductCard;
