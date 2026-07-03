import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Sparkles, Newspaper, Flame, Star, Tag, LayoutGrid, MessageSquareQuote } from "lucide-react";
import ProductCard from "@/components/ProductCard";
import BlogPostCard from "@/components/blog/BlogPostCard";
import { useShopData, type DBProduct } from "@/hooks/useShopData";
import { invokeWithRetry } from "@/lib/invokeWithRetry";
import { supabase } from "@/integrations/supabase/client";
import type { BlogPostSummary } from "@/lib/blog";
import { markdownUser } from "@/lib/markdownUser";
import { DEFAULT_HOME_PAGE_BLOCKS, normalizeHomePageBlocks, type HomePageBlock } from "@/components/AdminHomePageConfig";

/**
 * Home page dynamique (home_layout = "home_page").
 * Sections :
 *  - Bandeau "Promotions" (produits avec variante en promo)
 *  - Accès rapide catégories
 *  - Best-sellers (produits épinglés)
 *  - Nouveautés (12 derniers)
 *  - Avis clients (carrousel)
 *  - Derniers articles blog
 */
interface Props {
  onViewAllProducts: () => void;
  onViewAllPromos?: () => void;
  onSelectCategory?: (id: string) => void;
}

interface HomeReview {
  id: string;
  rating: number;
  comment: string;
  is_anonymous: boolean;
  username: string | null;
  created_at: string;
  product_id: string;
  product_name: string;
  product_image: string | null;
}

const HScroll = ({ children }: { children: React.ReactNode }) => (
  <div className="-mr-4 overflow-x-auto snap-x snap-mandatory scrollbar-hide">
    <div className="flex gap-3 pb-2 pr-4">{children}</div>
  </div>
);

const SectionHeader = ({
  icon: Icon,
  title,
  action,
}: {
  icon: any;
  title: string;
  action?: React.ReactNode;
}) => (
  <div className="flex items-center justify-between mb-3">
    <h2 className="font-display text-lg font-bold text-foreground flex items-center gap-2">
      <Icon size={18} className="text-primary" />
      {title}
    </h2>
    {action}
  </div>
);

const Stars = ({ value }: { value: number }) => (
  <div className="flex gap-0.5">
    {[1, 2, 3, 4, 5].map((s) => (
      <Star
        key={s}
        size={12}
        className={value >= s ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/30"}
      />
    ))}
  </div>
);

const HomePageLayout = ({ onViewAllProducts, onViewAllPromos, onSelectCategory }: Props) => {
  const { products, categories, loading: loadingProducts } = useShopData();
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [reviews, setReviews] = useState<HomeReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [blocks, setBlocks] = useState<HomePageBlock[]>(() => {
    try {
      const raw = localStorage.getItem("site_settings_cache");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.home_page_blocks) return normalizeHomePageBlocks(parsed.home_page_blocks);
      }
    } catch { /* ignore */ }
    return DEFAULT_HOME_PAGE_BLOCKS;
  });

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem("site_settings_cache");
        if (raw) {
          const parsed = JSON.parse(raw);
          setBlocks(normalizeHomePageBlocks(parsed?.home_page_blocks));
        }
      } catch { /* ignore */ }
    };
    window.addEventListener("site-settings-cache-updated", sync);
    return () => window.removeEventListener("site-settings-cache-updated", sync);
  }, []);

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

    (async () => {
      try {
        const { data } = await supabase.functions.invoke("product-reviews", {
          body: { action: "get_all_reviews" },
        });
        if (data?.success) setReviews((data.reviews || []).slice(0, 12));
      } finally {
        setLoadingReviews(false);
      }
    })();
  }, []);

  const activeProducts = useMemo(
    () => products.filter((p) => p.is_active !== false),
    [products],
  );

  const promoProducts = useMemo(
    () =>
      activeProducts
        .filter((p) => p.variants.some((v) => v.promo_price != null && (v.promo_price as number) > 0))
        .slice(0, 10),
    [activeProducts],
  );

  const bestSellers = useMemo(
    () => activeProducts.filter((p) => p.is_pinned).slice(0, 12),
    [activeProducts],
  );

  const recentProducts = useMemo(
    () =>
      activeProducts
        .slice()
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 12),
    [activeProducts],
  );

  const visibleCategories = useMemo(
    () => categories.slice().sort((a, b) => a.sort_order - b.sort_order).slice(0, 8),
    [categories],
  );

  const avgRating = useMemo(
    () => (reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0),
    [reviews],
  );

  const promoDiscount = (p: DBProduct): number => {
    const v = p.variants.find(
      (x) => x.promo_price != null && (x.promo_price as number) > 0 && x.promo_price! < x.price,
    );
    if (!v) return 0;
    return Math.round(((v.price - (v.promo_price as number)) / v.price) * 100);
  };

  const sectionsMap: Record<string, React.ReactNode> = {
    categories: visibleCategories.length > 0 && (
      {visibleCategories.length > 0 && (
        <section>
          <SectionHeader
            icon={LayoutGrid}
            title="Catégories"
            action={
              <button
                onClick={onViewAllProducts}
                className="text-xs text-primary hover:underline flex items-center gap-1"
              >
                Tout voir <ArrowRight size={12} />
              </button>
            }
          />
          <div className="grid grid-cols-4 gap-2">
            {visibleCategories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => onSelectCategory?.(cat.id)}
                className="aspect-square rounded-xl bg-card card-neon-border flex flex-col items-center justify-center gap-1 p-2 hover:neon-glow transition-all active:scale-95"
              >
                {cat.icon ? (
                  <span className="text-2xl leading-none">{cat.icon}</span>
                ) : (
                  <LayoutGrid size={20} className="text-primary" />
                )}
                <span className="text-[10px] font-medium text-foreground text-center line-clamp-2">
                  {cat.name}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Section Best-sellers */}
      {bestSellers.length > 0 && (
        <section>
          <SectionHeader
            icon={Star}
            title="Best-sellers"
            action={
              <button
                onClick={onViewAllProducts}
                className="text-xs text-primary hover:underline flex items-center gap-1"
              >
                Tout voir <ArrowRight size={12} />
              </button>
            }
          />
          <HScroll>
            {bestSellers.map((product, i) => (
              <div
                key={product.id}
                className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]"
              >
                <ProductCard product={product} index={i} compact />
              </div>
            ))}
          </HScroll>
        </section>
      )}

      {/* Section Nouveautés */}
      <section>
        <SectionHeader
          icon={Sparkles}
          title="Nouveautés"
          action={
            <button
              onClick={onViewAllProducts}
              className="text-xs text-primary hover:underline flex items-center gap-1"
            >
              Tous les produits <ArrowRight size={12} />
            </button>
          }
        />
        {loadingProducts ? (
          <p className="text-muted-foreground text-sm">Chargement…</p>
        ) : recentProducts.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun produit disponible.</p>
        ) : (
          <HScroll>
            {recentProducts.map((product, i) => (
              <div
                key={product.id}
                className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]"
              >
                <ProductCard product={product} index={i} compact />
              </div>
            ))}
          </HScroll>
        )}
      </section>

      {/* Section Avis clients */}
      {(loadingReviews || reviews.length > 0) && (
        <section>
          <SectionHeader
            icon={MessageSquareQuote}
            title="Avis clients"
            action={
              reviews.length > 0 ? (
                <div className="flex items-center gap-1.5">
                  <Stars value={Math.round(avgRating)} />
                  <span className="text-xs font-medium text-foreground">
                    {avgRating.toFixed(1)} · {reviews.length}
                  </span>
                </div>
              ) : null
            }
          />
          {loadingReviews ? (
            <p className="text-muted-foreground text-sm">Chargement…</p>
          ) : (
            <HScroll>
              {reviews.map((r) => (
                <Link
                  key={r.id}
                  to={`/product/${r.product_id}`}
                  className="snap-start shrink-0 w-[80%] sm:w-[55%] md:w-[38%] rounded-xl bg-card card-neon-border p-4 space-y-2 hover:neon-glow transition-shadow"
                >
                  <div className="flex items-center justify-between">
                    <Stars value={r.rating} />
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString("fr-FR", {
                        day: "2-digit",
                        month: "short",
                      })}
                    </span>
                  </div>
                  <p
                    className="text-sm text-foreground line-clamp-4"
                    dangerouslySetInnerHTML={{ __html: markdownUser(r.comment || "") }}
                  />
                  <div className="flex items-center gap-2 pt-2 border-t border-border/40">
                    {r.product_image && (
                      <img
                        src={r.product_image}
                        alt=""
                        className="w-8 h-8 rounded-md object-cover"
                        loading="lazy"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-medium text-foreground truncate">
                        {r.product_name}
                      </p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {r.is_anonymous ? "Anonyme" : r.username || "Utilisateur"}
                      </p>
                    </div>
                  </div>
                </Link>
              ))}
            </HScroll>
          )}
        </section>
      )}

      {/* Section Promos */}
      {promoProducts.length > 0 && (
        <section>
          <SectionHeader
            icon={Flame}
            title="Promotions"
            action={
              <button
                onClick={onViewAllPromos ?? onViewAllProducts}
                className="text-xs text-primary hover:underline flex items-center gap-1"
              >
                Toutes les offres <ArrowRight size={12} />
              </button>
            }
          />
          <HScroll>
            {promoProducts
              .slice()
              .sort((a, b) => promoDiscount(b) - promoDiscount(a))
              .map((product, i) => (
                <div
                  key={product.id}
                  className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]"
                >
                  <ProductCard product={product} index={i} compact promoDiscount={promoDiscount(product)} />
                </div>
              ))}
          </HScroll>
        </section>
      )}

      {/* Section Blog */}
      <section>
        <SectionHeader
          icon={Newspaper}
          title="Derniers articles"
          action={
            <Link
              to="/blog"
              className="text-xs text-primary hover:underline flex items-center gap-1"
            >
              Voir le blog <ArrowRight size={12} />
            </Link>
          }
        />
        {loadingPosts ? (
          <p className="text-muted-foreground text-sm">Chargement…</p>
        ) : posts.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun article pour le moment.</p>
        ) : (
          <HScroll>
            {posts.map((post) => (
              <div
                key={post.id}
                className="snap-start shrink-0 w-[80%] sm:w-[55%] md:w-[38%]"
              >
                <BlogPostCard post={post} />
              </div>
            ))}
          </HScroll>
        )}
      </section>
    </div>
  );
};

export default HomePageLayout;
