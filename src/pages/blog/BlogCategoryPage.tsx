import { blogBase } from "@/themes/bubbles/preview";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "@/lib/router-compat";
import { ArrowLeft, Folder } from "lucide-react";
import { fetchBlogCategories, fetchBlogCategoryBySlug, fetchBlogPosts } from "@/lib/blog/blog-public.functions";
import { BlogCategory, BlogPostSummary } from "@/lib/blog";
import BlogPostCard from "@/components/blog/BlogPostCard";
import BottomNav from "@/components/BottomNav";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { Button } from "@/components/ui/button";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";


const collectDescendants = (all: BlogCategory[], rootId: string): string[] => {
  const ids = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const c of all) {
      if (c.parent_id && ids.has(c.parent_id) && !ids.has(c.id)) {
        ids.add(c.id);
        added = true;
      }
    }
  }
  return Array.from(ids);
};

const BlogCategoryPage = ({ bubbles = false }: { bubbles?: boolean } = {}) => {
  const blogRoot = blogBase(typeof window !== "undefined" ? window.location.pathname : "/blog");
  const { slug } = useParams();
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const [cat, setCat] = useState<BlogCategory | null>(null);
  const [parent, setParent] = useState<BlogCategory | null>(null);
  const [children, setChildren] = useState<BlogCategory[]>([]);
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setCat(null);
      setParent(null);
      setChildren([]);
      setPosts([]);
      const [c, all] = await Promise.all([
        fetchBlogCategoryBySlug({ data: { slug } }).catch(() => null),
        fetchBlogCategories().catch(() => null),
      ]);
      if (cancelled) return;
      const category = (c?.item ?? null) as BlogCategory | null;
      const allCats: BlogCategory[] = (all?.items || []) as BlogCategory[];
      if (!category) {
        setLoading(false);
        return;
      }
      setCat(category);
      setParent(category.parent_id ? allCats.find((x) => x.id === category.parent_id) ?? null : null);
      setChildren(allCats.filter((x) => x.parent_id === category.id));
      const ids = collectDescendants(allCats, category.id);
      const p = await fetchBlogPosts({ data: { categoryIds: ids, limit: 100 } }).catch(() => null);
      if (cancelled) return;
      setPosts((p?.items || []) as BlogPostSummary[]);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [slug]);

  const handleTabChange = (tab: string) => {
    if (tab === "faq") navigate("/infos");
    else if (tab === "menu") navigate("/");
    else navigate(`/?tab=${tab}`);
  };

  const handleBack = () => {
    if (parent) navigate(`${blogRoot}/c/${parent.slug}`);
    else navigate(blogRoot);
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      <TelegramPageHeader
        title={loading ? "Chargement…" : cat?.name || "Catégorie introuvable"}
        icon={<Folder className="text-primary shrink-0" size={18} />}
      />
      <div className="px-4 py-6 max-w-2xl mx-auto">
        {!isTelegram && (
          <div className="flex items-center gap-3 mb-2">
            <Button variant="ghost" size="icon" onClick={handleBack} aria-label="Retour">
              <ArrowLeft size={20} />
            </Button>
            <Folder className="text-primary" size={20} />
            <h1 className="font-display text-xl font-bold neon-text truncate">
              {loading ? "Chargement…" : cat?.name || "Catégorie introuvable"}
            </h1>
          </div>
        )}
        {parent && (
          <p className={`text-xs text-muted-foreground mb-1 ${isTelegram ? "" : "ml-12"}`}>
            Dans <button onClick={handleBack} className="text-primary hover:underline">{parent.name}</button>
          </p>
        )}
        {cat?.description && <p className={`text-sm text-muted-foreground mb-4 ${isTelegram ? "" : "ml-12"}`}>{cat.description}</p>}

        {children.length > 0 && (
          <section className="mb-6">
            <h2 className="font-display text-base font-semibold text-foreground mb-2">Sous-catégories</h2>
            <div className="grid grid-cols-2 gap-2">
              {children.map((c) => (
                <Link
                  key={c.id}
                  to={`${blogRoot}/c/${c.slug}`}
                  className="rounded-xl bg-card card-neon-border p-3 text-sm text-foreground hover:text-primary truncate"
                >
                  <Folder size={14} className="inline mr-1 text-primary/70" />
                  {c.name}
                </Link>
              ))}
            </div>
          </section>
        )}

        <section>
          <h2 className="font-display text-base font-semibold text-foreground mb-3">Articles</h2>
          {loading ? (
            <p className="text-sm text-muted-foreground">Chargement…</p>
          ) : posts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun article dans cette catégorie.</p>
          ) : (
            <div className="space-y-3">
              {posts.map((p) => <BlogPostCard key={p.id} post={p} />)}
            </div>
          )}
        </section>
      </div>
      {!bubbles && <ScrollToTopButton />}
      {!bubbles && <BottomNav activeTab="faq" onTabChange={handleTabChange} />}
    </div>
  );
};

export default BlogCategoryPage;
