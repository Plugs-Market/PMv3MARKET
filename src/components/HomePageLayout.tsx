import { useEffect, useMemo, useState } from "react";
import { Link } from "@/lib/router-compat";
import { ArrowRight, Sparkles, Newspaper, Flame, Star, Tag, LayoutGrid, MessageSquareQuote } from "lucide-react";
import ProductCard from "@/components/ProductCard";
import BlogPostCard from "@/components/blog/BlogPostCard";
import CachedImage from "@/components/CachedImage";
import type { DBCategory, DBProduct } from "@/hooks/useShopData";
import { invokeWithRetry } from "@/lib/invokeWithRetry";
import { fetchBlogPosts } from "@/lib/blog/blog-public.functions";
import { supabase } from "@/integrations/supabase/client";
import { optimizedStorageUrl } from "@/lib/supabaseImage";
import type { BlogPostSummary } from "@/lib/blog";
import { markdownUser } from "@/lib/markdownUser";
import { DEFAULT_HOME_PAGE_BLOCKS, normalizeHomePageBlocks, normalizeHomeAnnouncements, type HomePageBlock, type HomeAnnouncement } from "@/components/AdminHomePageConfig";
import AnnouncementMarquee from "@/components/AnnouncementMarquee";

interface Props {
  categories: DBCategory[];
  products: DBProduct[];
  loadingProducts: boolean;
  onViewAllProducts: () => void;
  onViewAllPromos?: () => void;
  onViewAllRecent?: () => void;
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

const HomePageLayout = ({ categories, products, loadingProducts, onViewAllProducts, onViewAllPromos, onViewAllRecent, onSelectCategory }: Props) => {
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [reviews, setReviews] = useState<HomeReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const readCache = () => {
    try {
      const raw = localStorage.getItem("site_settings_cache");
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    return null;
  };
  const [blocks, setBlocks] = useState<HomePageBlock[]>(() => {
    const parsed = readCache();
    return parsed?.home_page_blocks ? normalizeHomePageBlocks(parsed.home_page_blocks) : DEFAULT_HOME_PAGE_BLOCKS;
  });
  const [announcements, setAnnouncements] = useState<HomeAnnouncement[]>(() => {
    const parsed = readCache();
    return normalizeHomeAnnouncements(parsed?.home_announcements);
  });
  const [bannerColors, setBannerColors] = useState<{ bg: string | null; text: string | null }>(() => {
    const parsed = readCache();
    return {
      bg: parsed?.announcement_bg_color ?? null,
      text: parsed?.announcement_text_color ?? null,
    };
  });

  useEffect(() => {
    const sync = () => {
      const parsed = readCache();
      if (parsed) {
        setBlocks(normalizeHomePageBlocks(parsed.home_page_blocks));
        setAnnouncements(normalizeHomeAnnouncements(parsed.home_announcements));
        setBannerColors({
          bg: parsed.announcement_bg_color ?? null,
          text: parsed.announcement_text_color ?? null,
        });
      }
    };
    window.addEventListener("site-settings-cache-updated", sync);
    return () => window.removeEventListener("site-settings-cache-updated", sync);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase
          .from("site_settings")
          .select("home_page_blocks, home_announcements, announcement_bg_color, announcement_text_color")
          .eq("id", 1)
          .maybeSingle();
        if (!data) return;
        const nextBlocks = normalizeHomePageBlocks((data as any).home_page_blocks);
        const nextAnn = normalizeHomeAnnouncements((data as any).home_announcements);
        const nextBg = (data as any).announcement_bg_color ?? null;
        const nextText = (data as any).announcement_text_color ?? null;
        setBlocks(nextBlocks);
        setAnnouncements(nextAnn);
        setBannerColors({ bg: nextBg, text: nextText });
        try {
          const raw = localStorage.getItem("site_settings_cache");
          const cached = raw ? JSON.parse(raw) : {};
          localStorage.setItem(
            "site_settings_cache",
            JSON.stringify({
              ...cached,
              home_page_blocks: nextBlocks,
              home_announcements: nextAnn,
              announcement_bg_color: nextBg,
              announcement_text_color: nextText,
            }),
          );
        } catch { /* ignore */ }
      } catch { /* ignore */ }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchBlogPosts({ data: { limit: 50 } });
        setPosts((data.items || []) as typeof posts);
      } finally {
        setLoadingPosts(false);
      }
    })();

    (async () => {
      try {
        const { data } = await supabase.functions.invoke("product-reviews", {
          body: { action: "get_all_reviews" },
        });
        if (data?.success) setReviews(data.reviews || []);
      } finally {
        setLoadingReviews(false);
      }
    })();
  }, []);

  const activeProducts = useMemo(
    () => products.filter((p) => p.is_active !== false),
    [products],
  );

  const limitOf = (id: string) => {
    const b = blocks.find((x) => x.id === id);
    return b?.limit ?? 12;
  };

  const blockOf = (id: string) => blocks.find((x) => x.id === id);

  /** Sélection manuelle prioritaire, sinon filtre par catégories (vide = toutes). */
  const scopeProducts = (id: string, list: DBProduct[]): DBProduct[] => {
    const b = blockOf(id);
    const productIds = b?.productIds ?? [];
    if (productIds.length > 0) {
      const byId = new Map(activeProducts.map((p) => [p.id, p]));
      return productIds.map((pid) => byId.get(pid)).filter(Boolean) as DBProduct[];
    }
    const categoryIds = b?.categoryIds ?? [];
    if (categoryIds.length === 0) return list;
    return list.filter((p) => (p.category_ids || []).some((c) => categoryIds.includes(c)));
  };

  const promoProducts = useMemo(
    () =>
      scopeProducts(
        "promos",
        activeProducts.filter((p) => p.variants.some((v) => v.promo_price != null && (v.promo_price as number) > 0)),
      ).slice(0, limitOf("promos")),
    [activeProducts, blocks],
  );

  const bestSellers = useMemo(
    () => scopeProducts("best_sellers", activeProducts.filter((p) => p.is_pinned)).slice(0, limitOf("best_sellers")),
    [activeProducts, blocks],
  );

  const recentProducts = useMemo(
    () =>
      scopeProducts(
        "new_products",
        activeProducts.slice().sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
      ).slice(0, limitOf("new_products")),
    [activeProducts, blocks],
  );

  const visibleCategories = useMemo(() => {
    const selected = blockOf("categories")?.categoryIds ?? [];
    const base = selected.length > 0 ? categories.filter((c) => selected.includes(c.id)) : categories;
    return base.slice().sort((a, b) => a.sort_order - b.sort_order).slice(0, limitOf("categories"));
  }, [categories, blocks]);

  const avgRating = useMemo(
    () => (reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0),
    [reviews],
  );

  const promoDiscount = (p: DBProduct): number => {
    const v = p.variants.find(
      (x) => x.promo_price != null && (x.promo_price as number) > 0 && (x.promo_price as number) < x.price,
    );
    if (!v) return 0;
    return Math.round(((v.price - (v.promo_price as number)) / v.price) * 100);
  };

  const sectionsMap: Record<string, React.ReactNode> = {
    categories: visibleCategories.length > 0 ? (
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
              {cat.image_url ? (
                <CachedImage
                  src={optimizedStorageUrl(cat.image_url, { width: 120, height: 120, quality: 72, resize: "cover" })}
                  fallbackSrc={cat.image_url}
                  alt={cat.name}
                  className="w-10 h-10 rounded-lg object-cover"
                  loading="lazy"
                  decoding="async"
                />
              ) : cat.icon ? (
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
    ) : null,

    best_sellers: bestSellers.length > 0 ? (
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
            <div key={product.id} className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]">
              <ProductCard product={product} index={i} compact />
            </div>
          ))}
        </HScroll>
      </section>
    ) : null,

    new_products: (
      <section>
        <SectionHeader
          icon={Sparkles}
          title="Nouveautés"
          action={
            <button
              onClick={onViewAllRecent ?? onViewAllProducts}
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
              <div key={product.id} className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]">
                <ProductCard product={product} index={i} compact />
              </div>
            ))}
          </HScroll>
        )}
      </section>
    ),

    reviews: (loadingReviews || reviews.length > 0) ? (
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
            {reviews.slice(0, limitOf("reviews")).map((r) => (
              <Link
                key={r.id}
                to={`/product/${r.product_id}`}
                className="snap-start shrink-0 w-[80%] sm:w-[55%] md:w-[38%] h-[11.25rem] rounded-xl bg-card card-neon-border p-4 flex flex-col hover:neon-glow transition-shadow"
              >
                <div className="flex h-4 shrink-0 items-center justify-between mb-1">
                  <Stars value={r.rating} />
                  <span className="text-[10px] text-muted-foreground">
                    {new Date(r.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })}
                  </span>
                </div>
                <div
                  className="h-20 min-h-20 max-h-20 shrink-0 overflow-hidden text-sm leading-5 text-foreground mb-2 [&_*]:m-0 [&_*]:leading-5"
                  dangerouslySetInnerHTML={{ __html: markdownUser(r.comment || "") }}
                />
                <div className="mt-auto flex h-12 shrink-0 items-center gap-2 border-t border-border/40 pt-2">
                  {r.product_image && (
                    <CachedImage
                      src={optimizedStorageUrl(r.product_image, { width: 96, height: 96, quality: 70, resize: "cover" })}
                      fallbackSrc={r.product_image}
                      alt=""
                      className="w-8 h-8 rounded-md object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-foreground truncate">{r.product_name}</p>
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
    ) : null,

    promos: promoProducts.length > 0 ? (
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
              <div key={product.id} className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]">
                <ProductCard product={product} index={i} compact promoDiscount={promoDiscount(product)} />
              </div>
            ))}
        </HScroll>
      </section>
    ) : null,

    blog: (
      <section>
        <SectionHeader
          icon={Newspaper}
          title="Derniers articles"
          action={
            <Link to="/blog" className="text-xs text-primary hover:underline flex items-center gap-1">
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
            {posts.slice(0, limitOf("blog")).map((post) => (
              <div key={post.id} className="snap-start shrink-0 w-[80%] sm:w-[55%] md:w-[38%] h-full">
                <BlogPostCard post={post} />
              </div>
            ))}
          </HScroll>
        )}
      </section>
    ),
  };

  return (
    <>
      <AnnouncementMarquee items={announcements} bgColor={bannerColors.bg} textColor={bannerColors.text} />
      <div className="px-4 py-6 space-y-10">
        {blocks
          .filter((b) => b.enabled)
          .map((b) => (
            <div key={b.id}>{sectionsMap[b.id]}</div>
          ))}
      </div>
    </>
  );
};

export default HomePageLayout;
