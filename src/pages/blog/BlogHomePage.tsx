import { blogBase } from "@/themes/bubbles/preview";
import BubblesPageHeader from "@/themes/bubbles/pages/BubblesPageHeader";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@/lib/router-compat";
import { ArrowLeft, Newspaper, Search, X } from "lucide-react";
import { blogCategoriesQuery, blogPostsQuery } from "@/lib/publicQueries";
import { BlogCategory, BlogPostSummary } from "@/lib/blog";
import BlogCategoryTree from "@/components/blog/BlogCategoryTree";
import BlogPostCard from "@/components/blog/BlogPostCard";
import BottomNav from "@/components/BottomNav";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";

const BlogHomePage = ({ bubbles = false }: { bubbles?: boolean } = {}) => {
  const blogRoot = blogBase(typeof window !== "undefined" ? window.location.pathname : "/blog");
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const catsQ = useQuery(blogCategoriesQuery());
  const postsQ = useQuery(blogPostsQuery(12));
  const [search, setSearch] = useState("");

  const cats = useMemo(() => ((catsQ.data?.items || []) as BlogCategory[]), [catsQ.data]);
  const posts = useMemo(() => ((postsQ.data?.items || []) as BlogPostSummary[]), [postsQ.data]);
  const loading = catsQ.isPending || postsQ.isPending;

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.excerpt ?? "").toLowerCase().includes(q) ||
        (p.author_name ?? "").toLowerCase().includes(q),
    );
  }, [posts, search]);


  const handleTabChange = (tab: string) => {
    if (tab === "faq") navigate("/infos");
    else if (tab === "menu") navigate("/");
    else navigate(`/?tab=${tab}`);
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      <TelegramPageHeader title="Forums & Blogs" icon={<Newspaper className="text-primary shrink-0" size={18} />} />
      <div className="px-4 py-6 max-w-2xl mx-auto">
        {bubbles && <div className="-mx-4 -mt-6 mb-4"><BubblesPageHeader title="Forums & Blogs" /></div>}
        {!isTelegram && !bubbles && (
          <div className="flex items-center gap-3 mb-6">
            <Button variant="ghost" size="icon" onClick={() => navigate("/infos")}>
              <ArrowLeft size={20} />
            </Button>
            <Newspaper className="text-primary" size={24} />
            <h1 className="font-display text-2xl font-bold neon-text">Forums & Blogs</h1>
          </div>
        )}

        {loading ? (
          <p className="text-muted-foreground text-center py-12">Chargement…</p>
        ) : (
          <>
            <section className="mb-8">
              <h2 className="font-display text-base font-semibold text-foreground mb-3">Catégories</h2>
              <div className="rounded-xl bg-card card-neon-border p-3">
                <BlogCategoryTree categories={cats} />
              </div>
            </section>

            <section className="mb-6">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher un article…"
                  className="pl-9 pr-9"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Effacer la recherche"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </section>

            <section>
              <h2 className="font-display text-base font-semibold text-foreground mb-3">
                {search ? `Résultats (${filteredPosts.length})` : "Derniers articles"}
              </h2>
              {filteredPosts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {search ? "Aucun article ne correspond à votre recherche." : "Aucun article publié."}
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredPosts.map((p) => <BlogPostCard key={p.id} post={p} />)}
                </div>
              )}
            </section>
          </>
        )}
      </div>
      {!bubbles && <ScrollToTopButton />}
      {!bubbles && <BottomNav activeTab="faq" onTabChange={handleTabChange} />}
    </div>
  );
};

export default BlogHomePage;
