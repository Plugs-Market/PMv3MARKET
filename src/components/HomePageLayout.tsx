import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Sparkles, Newspaper } from "lucide-react";
import ProductCard from "@/components/ProductCard";
import BlogPostCard from "@/components/blog/BlogPostCard";
import { useShopData } from "@/hooks/useShopData";
import { invokeWithRetry } from "@/lib/invokeWithRetry";
import type { BlogPostSummary } from "@/lib/blog";

/**
 * Nouvelle page d'accueil dynamique (home_layout = "home_page").
 * Sections en carrousel horizontal :
 *  - Produits récents (+ CTA "voir tous les produits")
 *  - Articles de blog récents (+ CTA "voir le blog")
 */
interface Props {
  onViewAllProducts: () => void;
}

const HomePageLayout = ({ onViewAllProducts }: Props) => {
  const { products, loading: loadingProducts } = useShopData();
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await invokeWithRetry("blog-public", {
          body: { action: "list_posts", limit: 10 },
        });
        if (data?.success) setPosts(data.items || []);
      } finally {
        setLoadingPosts(false);
      }
    })();
  }, []);

  const recentProducts = useMemo(() => {
    return products
      .filter((p) => p.is_active !== false)
      .slice()
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )
      .slice(0, 12);
  }, [products]);

  return (
    <div className="px-4 py-6 space-y-10">
      {/* Section Produits récents */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-lg font-bold text-foreground flex items-center gap-2">
            <Sparkles size={18} className="text-primary" />
            Nouveautés
          </h2>
          <button
            onClick={onViewAllProducts}
            className="text-xs text-primary hover:underline flex items-center gap-1"
          >
            Tous les produits <ArrowRight size={12} />
          </button>
        </div>

        {loadingProducts ? (
          <p className="text-muted-foreground text-sm">Chargement…</p>
        ) : recentProducts.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun produit disponible.</p>
        ) : (
          <div className="-mx-4 px-4 overflow-x-auto snap-x snap-mandatory scrollbar-none">
            <div className="flex gap-3 pb-2">
              {recentProducts.map((product, i) => (
                <div
                  key={product.id}
                  className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]"
                >
                  <ProductCard product={product} index={i} compact />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Section Blog */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-lg font-bold text-foreground flex items-center gap-2">
            <Newspaper size={18} className="text-primary" />
            Derniers articles
          </h2>
          <Link
            to="/blog"
            className="text-xs text-primary hover:underline flex items-center gap-1"
          >
            Voir le blog <ArrowRight size={12} />
          </Link>
        </div>

        {loadingPosts ? (
          <p className="text-muted-foreground text-sm">Chargement…</p>
        ) : posts.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun article pour le moment.</p>
        ) : (
          <div className="-mx-4 px-4 overflow-x-auto snap-x snap-mandatory scrollbar-none">
            <div className="flex gap-3 pb-2">
              {posts.map((post) => (
                <div
                  key={post.id}
                  className="snap-start shrink-0 w-[80%] sm:w-[55%] md:w-[38%]"
                >
                  <BlogPostCard post={post} />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export default HomePageLayout;
