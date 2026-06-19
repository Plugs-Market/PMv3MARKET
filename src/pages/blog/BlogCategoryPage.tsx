import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Folder } from "lucide-react";
import { invokeWithRetry } from "@/lib/invokeWithRetry";
import { BlogCategory, BlogPostSummary } from "@/lib/blog";
import BlogPostCard from "@/components/blog/BlogPostCard";
import BottomNav from "@/components/BottomNav";
import { Button } from "@/components/ui/button";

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

const BlogCategoryPage = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [cat, setCat] = useState<BlogCategory | null>(null);
  const [children, setChildren] = useState<BlogCategory[]>([]);
  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setCat(null);
      setChildren([]);
      setPosts([]);
      const [c, all] = await Promise.all([
        invokeWithRetry("blog-public", { body: { action: "get_category_by_slug", slug } }),
        invokeWithRetry("blog-public", { body: { action: "list_categories" } }),
      ]);
      if (cancelled) return;
      const category = c.data?.success ? c.data.item : null;
      const allCats: BlogCategory[] = all.data?.success ? all.data.items || [] : [];
      if (!category) {
        setLoading(false);
        return;
      }
      setCat(category);
      setChildren(allCats.filter((x) => x.parent_id === category.id));
      const ids = collectDescendants(allCats, category.id);
      const p = await invokeWithRetry("blog-public", {
        body: { action: "list_posts", category_ids: ids, limit: 100 },
      });
      if (cancelled) return;
      if (p.data?.success) setPosts(p.data.items || []);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [slug]);

  const handleTabChange = (tab: string) => {
    if (tab === "faq") navigate("/infos");
    else if (tab === "menu") navigate("/");
    else navigate(`/?tab=${tab}`);
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="px-4 py-6 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-2">
          <Button variant="ghost" size="icon" onClick={() => navigate("/blog")}>
            <ArrowLeft size={20} />
          </Button>
          <Folder className="text-primary" size={20} />
          <h1 className="font-display text-xl font-bold neon-text truncate">
            {loading ? "Chargement…" : cat?.name || "Catégorie introuvable"}
          </h1>
        </div>
        {cat?.description && <p className="text-sm text-muted-foreground mb-4 ml-12">{cat.description}</p>}

        {children.length > 0 && (
          <section className="mb-6">
            <h2 className="font-display text-base font-semibold text-foreground mb-2">Sous-catégories</h2>
            <div className="grid grid-cols-2 gap-2">
              {children.map((c) => (
                <Link
                  key={c.id}
                  to={`/blog/c/${c.slug}`}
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
      <BottomNav activeTab="faq" onTabChange={handleTabChange} />
    </div>
  );
};

export default BlogCategoryPage;
