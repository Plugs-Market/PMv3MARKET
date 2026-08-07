import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "@/lib/router-compat";
import { ArrowLeft } from "lucide-react";
import { useShopData } from "@/hooks/useShopData";
import { useCart } from "@/hooks/useCart";
import { useToast } from "@/hooks/use-toast";

/**
 * Page produit minimal — layout 2 colonnes side-by-side, galerie sticky.
 * Réutilise useShopData / useCart → même logique panier que le thème neon.
 */
const MinimalProduct = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { products, loading } = useShopData();
  const { addToCart } = useCart();
  const { toast } = useToast();

  const product = useMemo(
    () => products.find((p) => p.id === id),
    [products, id],
  );

  const variants = product?.variants ?? [];
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const selected = variants[selectedIdx];

  if (loading) {
    return (
      <div className="minimal-root">
        <div className="minimal-empty">Chargement…</div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="minimal-root">
        <div className="minimal-empty">
          Produit introuvable.{" "}
          <Link to="/" style={{ color: "hsl(var(--primary))" }}>
            Retour à l'accueil
          </Link>
        </div>
      </div>
    );
  }

  const img = product.image_urls?.[0] || product.image_url;
  const price = selected
    ? selected.promo_price ?? selected.price
    : product.price;

  const onAdd = async () => {
    if (!selected && variants.length > 0) {
      toast({ title: "Choisissez une variante", variant: "destructive" });
      return;
    }
    const price = selected ? selected.promo_price ?? selected.price : product.price ?? 0;
    const res = await addToCart({
      product_id: product.id,
      variant_id: selected?.id,
      variant_label: selected?.label,
      price,
      product_name: product.name,
      product_image: product.image_urls?.[0] || product.image_url || null,
      product_type: (product as any).product_type ?? "STANDARD",
      category_ids: product.category_ids,
    });
    if (res.success) {
      toast({ title: "Ajouté au panier" });
    } else if (res.error) {
      toast({ title: "Erreur", description: res.error, variant: "destructive" });
    }
  };

  return (
    <div className="minimal-root">
      <header className="minimal-topnav">
        <div className="minimal-topnav-inner">
          <Link to="/" className="minimal-logo">PMv2</Link>
          <nav className="minimal-navlinks">
            <Link to="/cart">Panier</Link>
          </nav>
        </div>
      </header>

      <div className="minimal-product-page">
        <div className="gallery">
          {img && <img src={img} alt={product.name} />}
        </div>
        <div>
          <button className="minimal-back" onClick={() => navigate(-1)}>
            <ArrowLeft size={14} /> Retour
          </button>
          <h1>{product.name}</h1>
          {product.description && <div className="desc">{product.description}</div>}

          {variants.length > 0 && (
            <div style={{ marginBottom: 28 }}>
              {variants.map((v, idx) => (
                <div
                  key={idx}
                  className="minimal-variant"
                  data-selected={selectedIdx === idx}
                  onClick={() => setSelectedIdx(idx)}
                >
                  <span className="lbl">{v.label}</span>
                  <span className="price">
                    {(v.promo_price ?? v.price).toFixed(2)} €
                  </span>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: 18, marginTop: 8 }}>
            <div style={{ fontFamily: "var(--font-display)", fontSize: 38, letterSpacing: "-0.02em" }}>
              {price?.toFixed(2)} €
            </div>
            <button className="minimal-cta" onClick={onAdd}>
              Ajouter au panier
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MinimalProduct;
