import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@/lib/router-compat";
import { ArrowRight, Sparkles, Newspaper, Flame, Star, LayoutGrid, MessageSquareQuote } from "lucide-react";
import ProductCard from "@/components/ProductCard";
import BlogPostCard from "@/components/blog/BlogPostCard";
import CachedImage from "@/components/CachedImage";
import { useShopData, type DBProduct } from "@/hooks/useShopData";
import { fetchBlogPosts } from "@/lib/blog/blog-public.functions";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllReviews } from "@/lib/reviews/reviews-public.functions";
import { optimizedStorageUrl } from "@/lib/supabaseImage";
import type { BlogPostSummary } from "@/lib/blog";
import { markdownUser } from "@/lib/markdownUser";
import { getNavIcon } from "@/lib/navIcons";

export type HomeSectionId = "categories" | "best_sellers" | "new_products" | "reviews" | "promos" | "blog";

interface SectionReview {
  id: string;
  rating: number;
  comment: string;
  created_at: string;
  product_id: string;
  product_name: string;
  product_image: string | null;
  username: string | null;
  is_anonymous: boolean;
}

const HScroll = ({ children }: { children: React.ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  const [pos, setPos] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const row = el.firstElementChild as HTMLElement | null;
    const measure = () => setCount(row ? row.children.length : 0);
    measure();
    let raf = 0;
    let last = -1;
    const onScroll = () => {
      if (raf) return; // un seul calcul par image affichée
      raf = requestAnimationFrame(() => {
        raf = 0;
        const max = el.scrollWidth - el.clientWidth;
        const n = row ? row.children.length : 0;
        const p = max > 0 && n > 1 ? Math.round(((el.scrollLeft / max) * (n - 1)) * 5) / 5 : 0;
        if (p !== last) { last = p; setPos(p); } // pas de rendu si rien ne change
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    const mo = new MutationObserver(measure);
    if (row) mo.observe(row, { childList: true });
    return () => { el.removeEventListener("scroll", onScroll); mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  const goTo = (i: number) => {
    const el = ref.current;
    const child = (el?.firstElementChild?.children[i] as HTMLElement | undefined);
    if (el && child) el.scrollTo({ left: child.offsetLeft - el.offsetLeft, behavior: "smooth" });
  };
  // PC : glisser à la souris et molette verticale -> défilement horizontal
  useEffect(() => {
    const el = ref.current;
    if (!el || !window.matchMedia("(pointer: fine)").matches) return;
    let down = false, startX = 0, startLeft = 0, moved = false;
    const md = (e: MouseEvent) => { down = true; moved = false; startX = e.pageX; startLeft = el.scrollLeft; };
    const mm = (e: MouseEvent) => {
      if (!down) return;
      const dx = e.pageX - startX;
      if (Math.abs(dx) > 5) { moved = true; el.style.scrollSnapType = "none"; el.scrollLeft = startLeft - dx; }
    };
    const mu = () => { if (!down) return; down = false; el.style.scrollSnapType = ""; };
    const click = (e: MouseEvent) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } };
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY > 0 && el.scrollLeft < max - 1) || (e.deltaY < 0 && el.scrollLeft > 0)) { e.preventDefault(); el.scrollLeft += e.deltaY; }
    };
    el.addEventListener("mousedown", md); window.addEventListener("mousemove", mm); window.addEventListener("mouseup", mu);
    el.addEventListener("click", click, true); el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("mousedown", md); window.removeEventListener("mousemove", mm); window.removeEventListener("mouseup", mu);
      el.removeEventListener("click", click, true); el.removeEventListener("wheel", wheel);
    };
  }, []);
  return (
    <div>
      <div ref={ref} className="hscroll-clean -mr-4 overflow-x-auto snap-x snap-mandatory">
        <div className="flex gap-3 pb-2 pr-4">{children}</div>
      </div>
      {count > 1 && (
        <div className="scroll-dots" role="tablist" aria-label="Position">
          {Array.from({ length: count }).map((_, i) => {
            const d = Math.min(1, Math.abs(pos - i));
            return (
              <button
                key={i}
                type="button"
                aria-label={`Aller à l'élément ${i + 1}`}
                onClick={() => goTo(i)}
                className="scroll-dot"
                style={{ width: `${6 + (1 - d) * 16}px`, opacity: 0.4 + (1 - d) * 0.6 }}
                data-active={d < 0.5}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};

const SectionHeader = ({ icon: Icon, title, action }: { icon: any; title: string; action?: React.ReactNode }) => (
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
      <Star key={s} size={12} className={value >= s ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/30"} />
    ))}
  </div>
);

const promoDiscount = (p: DBProduct): number => {
  const v = p.variants.find(
    (x) => x.promo_price != null && (x.promo_price as number) > 0 && (x.promo_price as number) < x.price,
  );
  if (!v) return 0;
  return Math.round(((v.price - (v.promo_price as number)) / v.price) * 100);
};

/**
 * Rend une section "home page" (catégories, best-sellers, nouveautés, avis,
 * promos, blog) de manière autonome — utilisable dans le Page Builder.
 */
const PageHomeSection = ({ sectionId, limit = 12, categoryIds = [], productIds = [], titleOverride, iconOverride, categoryBase = "/", allHref = "/" }: { sectionId: HomeSectionId; categoryBase?: string; allHref?: string; limit?: number; categoryIds?: string[]; productIds?: string[]; titleOverride?: string; iconOverride?: string }) => {
  const { products, categories, loading } = useShopData();
  /** Titre / icône personnalisables depuis le Page Builder. */
  const H = (defIcon: any, defTitle: string) => ({
    icon: iconOverride ? getNavIcon(iconOverride) : defIcon,
    title: (titleOverride || "").trim() || defTitle,
  });
  const navigate = useNavigate();
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(sectionId === "blog");
  const [reviews, setReviews] = useState<SectionReview[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(sectionId === "reviews");

  useEffect(() => {
    if (sectionId !== "blog") return;
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchBlogPosts({ data: { limit: 50 } });
        if (!cancelled) setPosts((data.items || []) as typeof posts);
      } finally {
        if (!cancelled) setLoadingPosts(false);
      }
    })();
    return () => { cancelled = true; };
  }, [sectionId]);

  useEffect(() => {
    if (sectionId !== "reviews") return;
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchAllReviews();
        if (!cancelled && data?.success) setReviews((data.reviews as any) || []);
      } finally {
        if (!cancelled) setLoadingReviews(false);
      }
    })();
    return () => { cancelled = true; };
  }, [sectionId]);

  const activeProducts = useMemo(() => products.filter((p) => p.is_active !== false), [products]);

  /** Sélection manuelle prioritaire, sinon filtre par catégories. */
  const manualList = useMemo(() => {
    if (productIds.length === 0) return null;
    const byId = new Map(activeProducts.map((p) => [p.id, p]));
    return productIds.map((id) => byId.get(id)).filter(Boolean) as DBProduct[];
  }, [productIds, activeProducts]);

  const scopedProducts = useMemo(() => {
    if (categoryIds.length === 0) return activeProducts;
    return activeProducts.filter((p) => (p.category_ids || []).some((c) => categoryIds.includes(c)));
  }, [activeProducts, categoryIds]);

  const avgRating = useMemo(
    () => (reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0),
    [reviews],
  );

  if (sectionId === "categories") {
    const filtered = categoryIds.length > 0 ? categories.filter((c) => categoryIds.includes(c.id)) : categories;
    const visible = filtered.slice().sort((a, b) => a.sort_order - b.sort_order).slice(0, limit);
    if (visible.length === 0) return null;
    return (
      <section>
        <SectionHeader
          {...H(LayoutGrid, "Catégories")}
          action={
            <button onClick={() => navigate(`${categoryBase}?category=__all__`)} className="text-xs text-primary hover:underline flex items-center gap-1">
              Tout voir <ArrowRight size={12} />
            </button>
          }
        />
        <div className="grid grid-cols-4 gap-2">
          {visible.map((cat) => (
            <button
              key={cat.id}
              onClick={() => navigate(`${categoryBase}?category=${cat.id}`)}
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
              <span className="text-[10px] font-medium text-foreground text-center line-clamp-2">{cat.name}</span>
            </button>
          ))}
        </div>
      </section>
    );
  }

  if (sectionId === "best_sellers") {
    const list = (manualList ?? scopedProducts.filter((p) => p.is_pinned)).slice(0, limit);
    if (loading) return <p className="text-muted-foreground text-sm">Chargement…</p>;
    if (list.length === 0) return null;
    return (
      <section>
        <SectionHeader
          {...H(Star, "Best-sellers")}
          action={
            <button type="button" onClick={() => navigate(allHref)} className="text-xs text-primary hover:underline flex items-center gap-1">
              Tout voir <ArrowRight size={12} />
            </button>
          }
        />
        <HScroll>
          {list.map((product, i) => (
            <div key={product.id} className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]">
              <ProductCard product={product} index={i} compact />
            </div>
          ))}
        </HScroll>
      </section>
    );
  }

  if (sectionId === "new_products") {
    const list = (manualList ?? scopedProducts
      .slice()
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())).slice(0, limit);
    return (
      <section>
        <SectionHeader
          {...H(Sparkles, "Nouveautés")}
          action={
            <button type="button" onClick={() => navigate(allHref === "/" ? "/" : `${allHref}&sort=recent`)} className="text-xs text-primary hover:underline flex items-center gap-1">
              Tous les produits <ArrowRight size={12} />
            </button>
          }
        />
        {loading ? (
          <p className="text-muted-foreground text-sm">Chargement…</p>
        ) : list.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun produit disponible.</p>
        ) : (
          <HScroll>
            {list.map((product, i) => (
              <div key={product.id} className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]">
                <ProductCard product={product} index={i} compact />
              </div>
            ))}
          </HScroll>
        )}
      </section>
    );
  }

  if (sectionId === "promos") {
    const list = (manualList ?? scopedProducts
      .filter((p) => p.variants.some((v) => v.promo_price != null && (v.promo_price as number) > 0))
      .sort((a, b) => promoDiscount(b) - promoDiscount(a))).slice(0, limit);
    if (loading) return <p className="text-muted-foreground text-sm">Chargement…</p>;
    if (list.length === 0) return null;
    return (
      <section>
        <SectionHeader
          {...H(Flame, "Promotions")}
          action={
            <button type="button" onClick={() => navigate(allHref === "/" ? "/" : `${allHref}&sort=promo`)} className="text-xs text-primary hover:underline flex items-center gap-1">
              Toutes les offres <ArrowRight size={12} />
            </button>
          }
        />
        <HScroll>
          {list.map((product, i) => (
            <div key={product.id} className="snap-start shrink-0 w-[70%] sm:w-[45%] md:w-[30%]">
              <ProductCard product={product} index={i} compact promoDiscount={promoDiscount(product)} />
            </div>
          ))}
        </HScroll>
      </section>
    );
  }

  if (sectionId === "reviews") {
    if (!loadingReviews && reviews.length === 0) return null;
    return (
      <section>
        <SectionHeader
          {...H(MessageSquareQuote, "Avis clients")}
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
            {reviews.slice(0, limit).map((r) => (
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
                      {r.is_anonymous || !r.username ? "Anonyme" : r.username}
                    </p>
                  </div>
                </div>
              </Link>
            ))}
          </HScroll>
        )}
      </section>
    );
  }

  if (sectionId === "blog") {
    return (
      <section>
        <SectionHeader
          {...H(Newspaper, "Derniers articles")}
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
            {posts.slice(0, limit).map((post) => (
              <div key={post.id} className="snap-start shrink-0 w-[80%] sm:w-[55%] md:w-[38%] h-full">
                <BlogPostCard post={post} />
              </div>
            ))}
          </HScroll>
        )}
      </section>
    );
  }

  return null;
};

export default PageHomeSection;
