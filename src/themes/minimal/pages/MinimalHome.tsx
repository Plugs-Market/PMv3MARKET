import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "@/lib/router-compat";
import { Search, ShoppingCart, User } from "lucide-react";
import { useShopData } from "@/hooks/useShopData";
import { useCart } from "@/hooks/useCart";
import { useAuth } from "@/hooks/useAuth";
import Index from "@/pages/Index";

/**
 * Home minimal — vraie UI alternative.
 * Layout : top-nav fixe blanche + hero grand format serif + chips de catégorie +
 * recherche + liste produit pleine largeur (image carrée 360px + détails à droite).
 *
 * Réutilise useShopData / useCart / useAuth → aucune divergence métier.
 *
 * Fallback : si l'URL contient un paramètre `tab` / `orders` / `ticket`
 * (profil, avis, FAQ, commandes, ticket…), on rend la page Index originale
 * pour garder toutes les fonctionnalités accessibles depuis le menu.
 */
const MinimalHome = () => {
  const [params] = useSearchParams();
  const { products, categories, loading, fresh } = useShopData();
  const { count: cartCount } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedCat, setSelectedCat] = useState<string>("__all__");
  const [query, setQuery] = useState("");

  const visibleProducts = useMemo(() => {
    let list = products.filter((p) => p.is_active !== false);
    if (selectedCat === "__all__") {
      
    } else {
      list = list.filter((p) => (p.category_ids ?? []).includes(selectedCat));
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.description ?? "").toLowerCase().includes(q),
      );
    }
    return list;
  }, [products, selectedCat, query]);

  const minPrice = (p: typeof products[number]) => {
    const variants = p.variants ?? [];
    if (variants.length === 0) return p.price ?? 0;
    return Math.min(...variants.map((v) => v.promo_price ?? v.price));
  };

  if (params.has("tab") || params.has("orders") || params.has("ticket")) {
    return <Index />;
  }

  return (
    <div className="minimal-root">
      <header className="minimal-topnav">
        <div className="minimal-topnav-inner">
          <Link to="/" className="minimal-logo">PMv2</Link>
          <nav className="minimal-navlinks">
            <Link to="/blog">Blog</Link>
            <Link to="/infos">Infos</Link>
            <button onClick={() => navigate("/cart")} aria-label="Panier">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <ShoppingCart size={16} />
                {cartCount > 0 ? cartCount : ""}
              </span>
            </button>
            <button
              onClick={() => navigate(user ? "/?tab=contact" : "/?tab=contact")}
              aria-label="Profil"
            >
              <User size={16} />
            </button>
          </nav>
        </div>
      </header>

      <section className="minimal-hero">
        <h1>Une boutique, repensée.</h1>
        <p>
          Tous les produits du catalogue PMv2 dans une interface claire,
          rapide et soignée. Choisissez votre catégorie, et laissez-vous guider.
        </p>
      </section>

      <div className="minimal-toolbar">
        {fresh && (
          <>
            <button
              className="minimal-chip"
              data-active={selectedCat === "__all__"}
              onClick={() => setSelectedCat("__all__")}
            >
              Tous
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                className="minimal-chip"
                data-active={selectedCat === c.id}
                onClick={() => setSelectedCat(c.id)}
              >
                {c.name}
              </button>
            ))}
          </>
        )}
        <div className="minimal-search">
          <Search size={14} style={{ opacity: 0.5 }} />
          <input
            type="search"
            placeholder="Rechercher un produit…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="minimal-grid">
        {(!fresh || loading) && (
          <div className="minimal-empty">Chargement…</div>
        )}
        {fresh && !loading && visibleProducts.length === 0 && (
          <div className="minimal-empty">Aucun produit pour le moment.</div>
        )}
        {fresh && visibleProducts.map((p) => {
          const img = p.image_urls?.[0] || p.image_url;
          return (
            <Link
              key={p.id}
              to={`/product/${p.id}`}
              className="minimal-product-row"
            >
              <div className="minimal-product-img">
                {img ? <img src={img} alt={p.name} loading="lazy" /> : null}
              </div>
              <div className="minimal-product-info">
                <h2>{p.name}</h2>
                {p.description && <p>{p.description}</p>}
                <div className="minimal-price">
                  à partir de {minPrice(p).toFixed(2)} €
                </div>
                <span className="minimal-cta">Voir le produit →</span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export default MinimalHome;
