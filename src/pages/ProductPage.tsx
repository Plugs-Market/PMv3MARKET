import { useState, useMemo } from "react";
import { parseBBCode } from "@/lib/bbcode";
import { useParams, useNavigate } from "@/lib/router-compat";
import { useShopData } from "@/hooks/useShopData";
import { useCart } from "@/hooks/useCart";
import { useAuth } from "@/hooks/useAuth";
import BottomNav from "@/components/BottomNav";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import ProductReviews from "@/components/ProductReviews";
import ProductVideoPlayer from "@/components/ProductVideoPlayer";
import ProductImageCarousel from "@/components/ProductImageCarousel";
import ProductStatsDialog from "@/components/ProductStatsDialog";
import { supabase } from "@/integrations/supabase/client";
import CachedImage from "@/components/CachedImage";
import { optimizedStorageUrl } from "@/lib/supabaseImage";
import { ArrowLeft, Package, ShoppingCart, Check, MapPin, Truck, Bike, Key, Wrench, RefreshCw, Eye, Star, BarChart3 } from "lucide-react";

const PRODUCT_TYPE_CONFIG: Record<string, { label: string; icon: typeof Package; color: string }> = {
  "MEET-UP": { label: "Meet-up", icon: MapPin, color: "bg-green-500/15 text-green-400 border-green-500/30" },
  "LIVRAISON": { label: "Livraison", icon: Bike, color: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30" },
  "ENVOIE POSTAL": { label: "Envoi postal", icon: Truck, color: "bg-blue-500/15 text-blue-400 border-blue-500/30" },
  "DIGITAL KEYS": { label: "Digital Keys", icon: Key, color: "bg-purple-500/15 text-purple-400 border-purple-500/30" },
  "SERVICES": { label: "Service", icon: Wrench, color: "bg-orange-500/15 text-orange-400 border-orange-500/30" },
  "KEYS": { label: "Keys", icon: Key, color: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30" },
  "ABONNEMENTS": { label: "Abonnement", icon: RefreshCw, color: "bg-pink-500/15 text-pink-400 border-pink-500/30" },
  "VITRINE": { label: "Vitrine", icon: Eye, color: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { shopInvoke } from "@/lib/shop/shop-admin-client";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";

const ProductPage = ({ hideBottomNav = false, cartHref = "/cart", hideScrollTop = false }: { hideBottomNav?: boolean; cartHref?: string; hideScrollTop?: boolean } = {}) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { products, categories, loading } = useShopData();
  const { addToCart, count: cartCount } = useCart();
  const { user } = useAuth();
  const { toast } = useToast();
  const { isTelegram } = useTelegram();
  const [selectedVariantIdx, setSelectedVariantIdx] = useState<number | null>(null);
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsData, setStatsData] = useState<any | null>(null);

  const product = products.find((p) => p.id === id);
  const productCategories = product
    ? categories.filter((c) => product.category_ids.includes(c.id))
    : [];
  const productSubcategories = productCategories.flatMap((c) =>
    c.subcategories.filter((s) => product?.subcategory_ids.includes(s.id)),
  );

  const productTypes = useMemo(
    () => (product?.product_type || "MEET-UP").split(",").map((t) => t.trim()).filter((t) => PRODUCT_TYPE_CONFIG[t]),
    [product?.product_type]
  );

  const groupedVariants = useMemo(() => {
    if (!product) return [];
    const groups = (product.variant_groups || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    return groups.map((g) => ({
      group: g,
      variants: product.variants.filter((v) => v.group_id === g.id),
    })).filter((x) => x.variants.length > 0);
  }, [product?.variants, product?.variant_groups]);

  const ungroupedVariants = useMemo(
    () => (product?.variants || []).filter((v) => !v.group_id),
    [product?.variants]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Chargement...</p>
      </div>
    );
  }

  const isAdmin = user?.grade === "Admin";

  if (!product || (!isAdmin && product.is_active === false)) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
        <p className="text-muted-foreground">Produit introuvable</p>
        <Button variant="outline" onClick={() => navigate("/")}>
          Retour
        </Button>
      </div>
    );
  }

  const videoUrls = product.video_urls?.length ? product.video_urls : (product.video_url ? [product.video_url] : []);
  const imageUrls = product.image_urls?.length ? product.image_urls : (product.image_url ? [product.image_url] : []);

  const hasGroups = groupedVariants.length > 0;

  const activeVariants = hasGroups
    ? (selectedGroupId ? (groupedVariants.find((g) => g.group.id === selectedGroupId)?.variants || []) : [])
    : ungroupedVariants;

  const hasVariants = hasGroups || ungroupedVariants.length > 0;
  const selectedVariant = selectedVariantIdx !== null ? activeVariants[selectedVariantIdx] || null : null;
  const effectivePrice = (v: { price: number; promo_price?: number | null } | null) =>
    v ? (v.promo_price && v.promo_price > 0 ? v.promo_price : v.price) : product.price;
  const displayPrice = effectivePrice(selectedVariant);
  const hasMultipleTypes = productTypes.length > 1;
  const effectiveType = hasMultipleTypes ? selectedType : productTypes[0] || null;
  const isVitrineOnly = productTypes.length > 0 && productTypes.every((t) => t === "VITRINE");
  const isSelectedVitrine = effectiveType === "VITRINE";
  const variantsReady = !hasVariants || (hasGroups ? !!selectedGroupId && selectedVariantIdx !== null : selectedVariantIdx !== null);
  const stockGroupId = hasGroups ? selectedGroupId : (selectedVariant?.group_id || null);
  const stockKey = stockGroupId || "_none_";
  const availableStock = product.stocks?.byGroup?.[stockKey] ?? 0;
  const stockDeduction = selectedVariant?.stock_deduction ?? 1;
  const outOfStock = product.stock_tracking_enabled && availableStock < stockDeduction;
  const canAdd = !isVitrineOnly && !isSelectedVitrine && variantsReady && (!hasMultipleTypes || !!selectedType) && !outOfStock;

  const handleAddToCart = async () => {
    if (hasVariants && !variantsReady) {
      toast({ title: hasGroups && !selectedGroupId ? "Sélectionnez un type" : "Sélectionnez une déclinaison", variant: "destructive" });
      return;
    }
    if (hasMultipleTypes && !selectedType) {
      toast({ title: "Sélectionnez un type de produit", variant: "destructive" });
      return;
    }

    const groupName = hasGroups && selectedGroupId
      ? (groupedVariants.find((g) => g.group.id === selectedGroupId)?.group.name?.trim() || "")
      : "";
    const composedLabel = selectedVariant
      ? (groupName ? `${groupName} — ${selectedVariant.label}` : selectedVariant.label)
      : undefined;

    setAdding(true);
    const result = await addToCart({
      product_id: product.id,
      variant_id: selectedVariant?.id,
      variant_label: composedLabel,
      price: displayPrice,
      selected_product_type: effectiveType || undefined,
      product_name: product.name,
      product_image: imageUrls[0] || null,
      product_type: product.product_type,
      category_ids: product.category_ids,
    });
    setAdding(false);

    if (result.success) {
      toast({ title: "Ajouté au panier !", description: composedLabel ? `${product.name} — ${composedLabel}` : product.name });
    } else if (result.requiresLogin) {
      toast({ title: "Connexion requise", description: "Connectez-vous pour ajouter ce produit au panier.", variant: "destructive" });
    } else {
      toast({ title: "Erreur", description: result.error, variant: "destructive" });
    }
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      {/* Mini App Telegram : le titre remonte dans la bande des contrôles natifs,
          le bouton retour interne est masqué (remplacé par le natif). */}
      <TelegramPageHeader
        sticky
        title={product.name}
        right={
          <Button variant="ghost" size="icon" className="relative flex-shrink-0 -mr-2" onClick={() => navigate(cartHref)}>
            <ShoppingCart size={20} className="text-primary" />
            {cartCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[9px] font-bold">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </Button>
        }
      />
      {!isTelegram && (
        <div className="sticky top-0 z-[1100] app-top-bar app-safe-top border-b border-border px-4 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
              <ArrowLeft size={20} />
            </Button>
            <h1 className="font-display font-bold text-foreground truncate">
              {product.name}
            </h1>
          </div>
          <Button variant="ghost" size="icon" className="relative flex-shrink-0" onClick={() => navigate(cartHref)}>
            <ShoppingCart size={20} className="text-primary" />
            {cartCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[9px] font-bold">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </Button>
        </div>
      )}

      {/* Images */}
      {imageUrls.length > 1 ? (
        <ProductImageCarousel
          images={imageUrls}
          alt={product.name}
          groupIds={product.image_group_ids}
          selectedGroupId={selectedGroupId}
        />
      ) : imageUrls.length === 1 ? (
        <CachedImage
          src={optimizedStorageUrl(imageUrls[0], { width: 900, height: 900, quality: 78, resize: "cover" })}
          fallbackSrc={imageUrls[0]}
          alt={product.name}
          className="w-full aspect-square object-cover"
        />
      ) : (
        <div className="w-full aspect-square bg-secondary flex items-center justify-center">
          <Package size={64} className="text-muted-foreground" />
        </div>
      )}

      {/* Details */}
      <div className={`px-4 py-5 space-y-4 ${product.is_pinned ? "bg-gradient-to-b from-primary/15 via-accent/5 to-transparent border-t-2 border-primary shadow-[inset_0_8px_24px_-12px_hsl(var(--primary)/0.6)]" : ""}`}>
        {product.is_pinned && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-primary to-accent text-primary-foreground text-[10px] font-bold uppercase shadow-[0_0_14px_-2px_hsl(var(--primary)/0.7)]">
            <Star size={12} className="fill-current" />
            Produit en vedette
          </div>
        )}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-bold text-foreground">
              {product.name}
            </h2>
            {productTypes.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {productTypes.map((type) => {
                  const cfg = PRODUCT_TYPE_CONFIG[type];
                  const Icon = cfg.icon;
                  return (
                    <span key={type} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold uppercase border ${cfg.color}`}>
                      <Icon size={12} />
                      {cfg.label}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          {selectedVariant?.promo_price && selectedVariant.promo_price > 0 ? (
            <div className="flex flex-col items-end leading-tight whitespace-nowrap">
              <span className="text-xs line-through text-muted-foreground">{selectedVariant.price.toFixed(2)} €</span>
              <span className="text-lg font-bold text-primary">{selectedVariant.promo_price.toFixed(2)} €</span>
            </div>
          ) : (
            <span className="text-lg font-bold text-primary whitespace-nowrap">{displayPrice.toFixed(2)} €</span>
          )}
        </div>

        {/* Group selection (when product has variant groups) */}
        {hasGroups && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">Choisir un type</h3>
            <div className="grid grid-cols-2 gap-2">
              {groupedVariants.map(({ group }, i) => {
                const isSelected = selectedGroupId === group.id;
                return (
                  <button
                    key={group.id}
                    onClick={() => { setSelectedGroupId(group.id); setSelectedVariantIdx(null); }}
                    data-pp-type data-selected={isSelected} className={`px-3 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                      isSelected
                        ? "bg-primary/10 border-primary ring-1 ring-primary text-foreground"
                        : "bg-secondary border-border text-foreground hover:border-primary/40"
                    }`}
                  >
                    {group.name?.trim() || `Type ${i + 1}`}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Variants selection */}
        {hasVariants && activeVariants.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">Choisir une déclinaison</h3>
            <div className="grid gap-2">
              {activeVariants.map((v, i) => {
                const isSelected = selectedVariantIdx === i;
                const hasPromo = !!v.promo_price && v.promo_price > 0;
                return (
                  <button
                    key={v.id || i}
                    onClick={() => setSelectedVariantIdx(i)}
                    data-pp-variant data-selected={isSelected}
                    className={`flex items-center justify-between px-4 py-3 rounded-xl border transition-all duration-200 ${
                      isSelected
                        ? "bg-primary/10 border-primary ring-1 ring-primary"
                        : "bg-secondary border-border hover:border-primary/40"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {isSelected && <Check size={16} className="text-primary" />}
                      <span className="text-sm font-medium text-foreground">{v.label}</span>
                    </div>
                    {hasPromo ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs line-through text-muted-foreground">{v.price.toFixed(2)} €</span>
                        <span className="text-sm font-bold text-primary">{v.promo_price!.toFixed(2)} €</span>
                      </div>
                    ) : (
                      <span className="text-sm font-bold text-primary">{v.price.toFixed(2)} €</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}


        {(productCategories.length > 0 || productSubcategories.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {productCategories.map((c) => (
              <span key={c.id} className="px-3 py-1 rounded-full bg-secondary text-xs font-medium text-foreground border border-border">
                {c.name}
              </span>
            ))}
            {productSubcategories.map((s) => (
              <span key={s.id} className="px-3 py-1 rounded-full bg-primary/10 text-xs font-medium text-primary border border-primary/20">
                {s.name}
              </span>
            ))}
          </div>
        )}

        {/* Type selector when product has multiple types */}
        {hasMultipleTypes && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">
              Choisir le type de commande
            </h3>
            <div className="grid gap-2">
              {productTypes.map((type) => {
                const cfg = PRODUCT_TYPE_CONFIG[type];
                const Icon = cfg.icon;
                const isSelected = selectedType === type;
                return (
                  <button
                    key={type}
                    onClick={() => setSelectedType(type)}
                    data-pp-delivery data-selected={isSelected}
                    className={`flex items-center justify-between px-4 py-3 rounded-xl border transition-all duration-200 ${
                      isSelected
                        ? "bg-primary/10 border-primary ring-1 ring-primary"
                        : "bg-secondary border-border hover:border-primary/40"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {isSelected && <Check size={16} className="text-primary" />}
                      <Icon size={16} className="text-primary" />
                      <span className="text-sm font-medium text-foreground">{cfg.label}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Add to cart button — hidden for produits Vitrine */}
        {isVitrineOnly ? (
          <div className="w-full h-12 flex items-center justify-center gap-2 rounded-md border border-slate-500/30 bg-slate-500/10 text-slate-300 text-sm font-semibold">
            <Eye size={18} />
            Produit vitrine — non disponible à l'achat
          </div>
        ) : (
          <Button
            onClick={handleAddToCart}
            disabled={adding || !canAdd}
            className="w-full h-12 text-base font-bold gap-2"
          >
            <ShoppingCart size={20} />
            {adding
              ? "Ajout..."
              : hasVariants && selectedVariantIdx === null
                ? "Sélectionnez une déclinaison"
                : hasMultipleTypes && !selectedType
                  ? "Sélectionnez un type"
                  : isSelectedVitrine
                    ? "Type vitrine — non achetable"
                    : outOfStock
                      ? "Rupture de stock"
                      : `Ajouter au panier — ${displayPrice.toFixed(2)} €`}
          </Button>
        )}

        {product.description && (
          <div
            className="text-sm text-muted-foreground leading-relaxed prose prose-sm prose-invert max-w-none"
            dangerouslySetInnerHTML={{ __html: parseBBCode(product.description) }}
          />
        )}

        {/* Video carousel */}
        {videoUrls.length > 0 && (
          <ProductVideoPlayer
            videoUrls={videoUrls}
            productName={product.name}
            groupIds={product.video_group_ids}
            selectedGroupId={selectedGroupId}
          />
        )}

        {/* Avis */}
        {product.stats_public && (
          <button
            onClick={async () => {
              setShowStats(true);
              setStatsLoading(true);
              setStatsData(null);
              const token = localStorage.getItem("plugs_market_token");
              const { data } = await shopInvoke({
                body: { action: "get_product_stats", product_id: product.id, session_token: token },
              });
              setStatsLoading(false);
              if (data?.success) setStatsData(data.stats);
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-primary/40 bg-primary/5 hover:border-primary hover:bg-primary/10 transition-all text-sm font-medium text-foreground"
          >
            <BarChart3 size={16} className="text-primary" />
            Voir les statistiques de vente
          </button>
        )}

        <ProductStatsDialog
          open={showStats}
          onOpenChange={(v) => { setShowStats(v); if (!v) setStatsData(null); }}
          productName={product.name}
          loading={statsLoading}
          stats={statsData}
          publicView

        />

        <ProductReviews productId={product.id} />
      </div>

      {!hideScrollTop && <ScrollToTopButton />}

      {!hideBottomNav && <BottomNav activeTab="menu" onTabChange={() => navigate("/")} />}
    </div>
  );
};

export default ProductPage;