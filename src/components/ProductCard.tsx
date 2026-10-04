import { useNavigate, useLocation } from "@/lib/router-compat";
import { productPath } from "@/themes/bubbles/preview";
import { useState, useMemo } from "react";
import { DBProduct } from "@/hooks/useShopData";
import { Package, MapPin, Truck, Bike, Key, Wrench, RefreshCw, Eye, Star, Tag } from "lucide-react";
import { parseBBCode } from "@/lib/bbcode";
import CachedImage from "@/components/CachedImage";
import { optimizedStorageUrl } from "@/lib/supabaseImage";

const PRODUCT_TYPE_CONFIG: Record<string, { label: string; icon: typeof Package; color: string }> = {
  "MEET-UP": { label: "Meet-up", icon: MapPin, color: "bg-green-500/15 text-green-400 border-green-500/30" },
  "LIVRAISON": { label: "Livraison", icon: Bike, color: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30" },
  "ENVOIE POSTAL": { label: "Postal", icon: Truck, color: "bg-blue-500/15 text-blue-400 border-blue-500/30" },
  "DIGITAL KEYS": { label: "Digital", icon: Key, color: "bg-purple-500/15 text-purple-400 border-purple-500/30" },
  "SERVICES": { label: "Service", icon: Wrench, color: "bg-orange-500/15 text-orange-400 border-orange-500/30" },
  "KEYS": { label: "Keys", icon: Key, color: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30" },
  "ABONNEMENTS": { label: "Abo", icon: RefreshCw, color: "bg-pink-500/15 text-pink-400 border-pink-500/30" },
  "VITRINE": { label: "Vitrine", icon: Eye, color: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};

interface ProductCardProps {
  product: DBProduct;
  index: number;
  compact?: boolean;
  promoDiscount?: number;
}

const ProductCard = ({ product, index, compact, promoDiscount }: ProductCardProps) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const goToProduct = () => navigate(productPath(pathname, product.id));

  const groups = product.variant_groups || [];
  const hasGroups = groups.length > 0;
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(hasGroups ? groups[0].id : null);
  const [openTitles, setOpenTitles] = useState(false);
  const [openPrices, setOpenPrices] = useState(false);

  const filteredVariants = useMemo(() => {
    if (!hasGroups) return product.variants;
    return product.variants.filter((v) => v.group_id === selectedGroupId);
  }, [hasGroups, product.variants, selectedGroupId]);

  return (
    <div
      data-product-link={product.id}
      className={`relative min-w-0 max-w-full rounded-xl bg-card animate-fade-in transition-all duration-300 h-full ${
        product.is_pinned
          ? "border border-primary/40 bg-gradient-to-br from-primary/10 via-card to-accent/5 hover:border-primary/60"
          : "card-neon-border hover:border-primary/40"
      } ${openTitles || openPrices ? "z-[100]" : "z-0"} ${compact ? "flex flex-col" : "flex flex-row sm:flex-col"}`}
      style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
    >
      <div
        className={`relative overflow-hidden cursor-pointer ${compact ? "w-full aspect-square rounded-t-xl" : "w-[130px] min-w-[130px] sm:w-full sm:min-w-0 aspect-square rounded-l-xl sm:rounded-l-none sm:rounded-t-xl"}`}
        onClick={goToProduct}
      >
        {product.image_url ? (
          <CachedImage
            src={optimizedStorageUrl(product.image_url, { width: 400, height: 400, quality: 70, resize: "cover" })}
            fallbackSrc={product.image_url}
            alt={product.name}
            width={400}
            height={400}
            loading={index < 4 ? "eager" : "lazy"}
            decoding="async"
            // @ts-ignore - fetchpriority is valid HTML attribute
            fetchPriority={index < 4 ? "high" : "low"}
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
            <div data-pc-labels className="absolute top-2 left-2 right-2 flex items-start justify-between gap-2 pointer-events-none">
              <div className="flex flex-col items-start gap-1 min-w-0 flex-1">
                {types.map((type) => {
                  const cfg = PRODUCT_TYPE_CONFIG[type];
                  const Icon = cfg.icon;
                  return (
                    <span key={type} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border backdrop-blur-xs whitespace-nowrap max-w-full ${cfg.color}`}>
                      <Icon size={10} className="shrink-0" />
                      <span className="truncate">{cfg.label}</span>
                    </span>
                  );
                })}
              </div>
              {product.is_pinned && (
                <span
                  title="En vedette"
                  aria-label="En vedette"
                  className="shrink-0 inline-flex items-center justify-center w-5 h-5 rounded-full bg-gradient-to-br from-primary to-accent text-primary-foreground shadow-[0_0_10px_-2px_hsl(var(--primary)/0.8)]"
                >
                  <Star size={11} className="fill-current" />
                </span>
              )}
            </div>
          );
        })()}
        {!product.product_type && product.is_pinned && (
          <span
            title="En vedette"
            aria-label="En vedette"
            className="absolute top-2 right-2 inline-flex items-center justify-center w-5 h-5 rounded-full bg-gradient-to-br from-primary to-accent text-primary-foreground shadow-[0_0_10px_-2px_hsl(var(--primary)/0.8)]"
          >
            <Star size={11} className="fill-current" />
          </span>
        )}
        {promoDiscount && promoDiscount > 0 && (
          <span data-pc-promo className="absolute bottom-2 left-2 z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gradient-to-r from-rose-500 to-orange-500 text-white text-[10px] font-bold shadow-[0_2px_10px_-2px_rgba(244,63,94,0.6)] backdrop-blur-xs">
            <Tag size={10} /> -{promoDiscount}%
          </span>
        )}
        {product.stock_tracking_enabled && (() => {
          const byGroup = product.stocks?.byGroup || {};
          const total = product.stocks?.total ?? 0;
          if (!product.variants || product.variants.length === 0) {
            return total <= 0;
          }
          const anyPurchasable = product.variants.some((v) => {
            const groupKey = v.group_id || "_none_";
            const available = Number(byGroup[groupKey] ?? 0);
            const deduction = Number(v.stock_deduction ?? 1) || 1;
            return available >= deduction;
          });
          return !anyPurchasable;
        })() && (
          <span data-pc-promo className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-destructive/90 text-destructive-foreground text-[9px] font-bold uppercase backdrop-blur-xs">
            Rupture
          </span>
        )}
      </div>
      <div className="p-3 flex flex-col flex-1 min-w-0 gap-1.5">
        <h3
          className="font-display font-semibold text-xs sm:text-sm text-foreground truncate cursor-pointer hover:text-primary transition-colors"
          onClick={goToProduct}
        >
          {product.name}
        </h3>
        <div
          className="text-[10px] text-muted-foreground line-clamp-2 min-h-[28px] break-words [overflow-wrap:anywhere]"
          dangerouslySetInnerHTML={{ __html: product.description ? parseBBCode(product.description) : "" }}
        />
        <div className="mt-auto pt-2 flex flex-col gap-1 min-w-0">
          {hasGroups ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => { setOpenTitles((o) => !o); setOpenPrices(false); }}
                data-pc-select="type" className="w-full cursor-pointer card-neon-border rounded-full px-3 h-[24px] flex items-center justify-between gap-1 text-[10px] text-primary"
              >
                <span className="truncate">{groups.find((g) => g.id === selectedGroupId)?.name || "Déclinaison"}</span>
                <span className={`opacity-70 transition-transform ${openTitles ? "rotate-180" : ""}`}>▾</span>
              </button>
              {openTitles && (
                <>
                  <div className="fixed inset-0 z-[90]" onClick={() => setOpenTitles(false)} />
                  <ul data-pc-menu className="absolute left-0 right-0 bottom-full mb-1 z-[120] max-h-32 overflow-y-auto rounded-lg border border-primary/30 bg-popover shadow-xl p-1 text-[10px] text-foreground space-y-0.5">
                    {groups.map((g) => (
                      <li key={g.id} className="w-full">
                        <button
                          type="button"
                          onClick={() => { setSelectedGroupId(g.id); setOpenTitles(false); }}
                          data-pc-option data-selected={g.id === selectedGroupId} className={`w-full text-left truncate px-2 py-1 rounded-full transition-colors ${g.id === selectedGroupId ? "bg-primary/15 text-primary" : "hover:bg-primary/10"}`}
                        >
                          {g.name || "Sans nom"}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ) : (
            <div className="h-[24px]" aria-hidden />
          )}
          {product.variants.length > 0 ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => { setOpenPrices((o) => !o); setOpenTitles(false); }}
                data-pc-select="price" className="w-full cursor-pointer card-neon-border rounded-full px-3 h-[24px] flex items-center justify-between gap-1 text-[10px] text-primary"
              >
                {filteredVariants[0] ? (() => {
                  const fv = filteredVariants[0];
                  const hasPromo = !!fv.promo_price && fv.promo_price > 0;
                  return (
                    <span className="truncate flex-1 min-w-0 flex items-center justify-between gap-2">
                      <span className="truncate min-w-0">{fv.label}</span>
                      {hasPromo ? (
                        <span className="shrink-0 flex items-center gap-1">
                          <span className="line-through text-muted-foreground">{fv.price.toFixed(2)}</span>
                          <span className="font-bold">{fv.promo_price!.toFixed(2)} €</span>
                        </span>
                      ) : (
                        <span className="shrink-0 font-bold">{fv.price.toFixed(2)} €</span>
                      )}
                    </span>
                  );
                })() : (
                  <span className="truncate">Aucun prix</span>
                )}
                <span className={`opacity-70 transition-transform ${openPrices ? "rotate-180" : ""}`}>▾</span>
              </button>
              {openPrices && (
                <>
                  <div className="fixed inset-0 z-[90]" onClick={() => setOpenPrices(false)} />
                  <ul data-pc-menu className="absolute left-0 right-0 bottom-full mb-1 z-[120] max-h-32 overflow-y-auto rounded-lg border border-primary/30 bg-popover shadow-xl p-1 text-[10px] text-foreground space-y-0.5">
                    {filteredVariants.map((v, i) => {
                      const hasPromo = !!v.promo_price && v.promo_price > 0;
                      return (
                        <li key={`p-${i}`} data-pc-option className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-full transition-colors hover:bg-primary/10">
                          <span className="truncate">{v.label}</span>
                          {hasPromo ? (
                            <span className="shrink-0 flex items-center gap-1">
                              <span className="line-through text-muted-foreground">{v.price.toFixed(2)}</span>
                              <span className="font-bold text-primary">{v.promo_price!.toFixed(2)} €</span>
                            </span>
                          ) : (
                            <span className="shrink-0 font-bold text-primary">{v.price.toFixed(2)} €</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          ) : (
            <div data-pc-select="price" className="w-full card-neon-border rounded-full px-3 h-[24px] flex items-center justify-center gap-1 text-[10px] text-primary">
              <span className="font-bold">{product.price.toFixed(2)} €</span>
            </div>
          )}
        </div>
        <button
          onClick={goToProduct}
          data-pc-view className="w-full h-[22px] rounded-full text-[9px] font-semibold text-primary border border-primary/30 bg-primary/5 hover:bg-primary/15 transition-colors text-center flex items-center justify-center"
        >
          VOIR LE PRODUIT
        </button>
      </div>
    </div>
  );
};

export default ProductCard;
