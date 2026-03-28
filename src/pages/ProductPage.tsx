import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useShopData } from "@/hooks/useShopData";
import { useCart } from "@/hooks/useCart";
import { useAuth } from "@/hooks/useAuth";
import BottomNav from "@/components/BottomNav";
import ProductReviews from "@/components/ProductReviews";
import { ArrowLeft, Package, ShoppingCart, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

const ProductPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { products, categories, loading } = useShopData();
  const { addToCart } = useCart();
  const { user } = useAuth();
  const { toast } = useToast();
  const [selectedVariantIdx, setSelectedVariantIdx] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  const product = products.find((p) => p.id === id);
  const productCategories = product
    ? categories.filter((c) => product.category_ids.includes(c.id))
    : [];
  const productSubcategories = productCategories.flatMap((c) =>
    c.subcategories.filter((s) => product?.subcategory_ids.includes(s.id)),
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Chargement...</p>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
        <p className="text-muted-foreground">Produit introuvable</p>
        <Button variant="outline" onClick={() => navigate("/")}>
          Retour
        </Button>
      </div>
    );
  }

  const hasVariants = product.variants.length > 0;
  const selectedVariant = hasVariants && selectedVariantIdx !== null ? product.variants[selectedVariantIdx] : null;
  const displayPrice = selectedVariant ? selectedVariant.price : product.price;
  const canAdd = !hasVariants || selectedVariantIdx !== null;

  const handleAddToCart = async () => {
    if (!user) {
      toast({ title: "Connexion requise", description: "Connectez-vous pour ajouter au panier.", variant: "destructive" });
      return;
    }
    if (!canAdd) {
      toast({ title: "Sélectionnez une déclinaison", variant: "destructive" });
      return;
    }

    setAdding(true);
    const result = await addToCart({
      product_id: product.id,
      variant_id: selectedVariant?.id,
      variant_label: selectedVariant?.label,
      price: displayPrice,
    });
    setAdding(false);

    if (result.success) {
      toast({ title: "Ajouté au panier !", description: selectedVariant ? `${product.name} — ${selectedVariant.label}` : product.name });
    } else {
      toast({ title: "Erreur", description: result.error, variant: "destructive" });
    }
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-background/80 backdrop-blur-md border-b border-border px-4 py-3 flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
          <ArrowLeft size={20} />
        </Button>
        <h1 className="font-display font-bold text-foreground truncate">
          {product.name}
        </h1>
      </div>

      {/* Image */}
      {product.image_url ? (
        <img
          src={product.image_url}
          alt={product.name}
          className="w-full aspect-square object-cover"
        />
      ) : (
        <div className="w-full aspect-square bg-secondary flex items-center justify-center">
          <Package size={64} className="text-muted-foreground" />
        </div>
      )}

      {/* Details */}
      <div className="px-4 py-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-foreground">
            {product.name}
          </h2>
          <span className="text-lg font-bold text-primary whitespace-nowrap">
            {displayPrice.toFixed(2)} €
          </span>
        </div>

        {/* Variants selection */}
        {hasVariants && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">Choisir une déclinaison</h3>
            <div className="grid gap-2">
              {product.variants.map((v, i) => {
                const isSelected = selectedVariantIdx === i;
                return (
                  <button
                    key={i}
                    onClick={() => setSelectedVariantIdx(i)}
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
                    <span className="text-sm font-bold text-primary">{v.price.toFixed(2)} €</span>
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

        {product.description && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            {product.description}
          </p>
        )}

        {product.video_url && (
          <div className="rounded-xl overflow-hidden border border-border">
            <video
              src={product.video_url}
              controls
              playsInline
              preload="metadata"
              className="w-full"
            />
          </div>
        )}

        {/* Add to cart button */}
        <Button
          onClick={handleAddToCart}
          disabled={adding || (hasVariants && selectedVariantIdx === null)}
          className="w-full h-12 text-base font-bold gap-2"
        >
          <ShoppingCart size={20} />
          {adding ? "Ajout..." : hasVariants && selectedVariantIdx === null ? "Sélectionnez une déclinaison" : `Ajouter au panier — ${displayPrice.toFixed(2)} €`}
        </Button>

        {/* Avis */}
        <ProductReviews productId={product.id} />
      </div>

      <BottomNav activeTab="menu" onTabChange={() => navigate("/")} />
    </div>
  );
};

export default ProductPage;
