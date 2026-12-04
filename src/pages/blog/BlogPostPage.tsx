import { blogBase } from "@/themes/bubbles/preview";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "@/lib/router-compat";
import { ArrowLeft, Calendar, Eye, User } from "lucide-react";
import { fetchBlogPostBySlug } from "@/lib/blog/blog-public.functions";
import { BlogPost } from "@/lib/blog";
import { markdownUser } from "@/lib/markdownUser";
import { splitBlogContent } from "@/lib/blog/youtube";
import BlogComments from "@/components/blog/BlogComments";
import BottomNav from "@/components/BottomNav";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import { Button } from "@/components/ui/button";
import { useTelegram } from "@/hooks/useTelegram";

const fmt = (s: string | null) => {
  if (!s) return "";
  try { return new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }); }
  catch { return ""; }
};

const BlogPostPage = ({ bubbles = false }: { bubbles?: boolean } = {}) => {
  const blogRoot = blogBase(typeof window !== "undefined" ? window.location.pathname : "/blog");
  const { slug } = useParams();
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const [post, setPost] = useState<BlogPost | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setLoading(true);
    setPost(null);
    (async () => {
      let visitorId = localStorage.getItem("plugs_blog_visitor_id");
      if (!visitorId) {
        visitorId = (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));
        localStorage.setItem("plugs_blog_visitor_id", visitorId);
      }
      const session_token = localStorage.getItem("plugs_market_token");
      try {
        const data = await fetchBlogPostBySlug({
          data: { slug, visitorId, sessionToken: session_token },
        });
        if (cancelled) return;
        setPost((data.item as BlogPost | null) ?? null);
      } catch { /* ignore */ }
      if (cancelled) return;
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
      {/* Le body protège le contenu des commandes natives et de l'encoche. */}
      <div
        className="px-4 py-6 max-w-2xl mx-auto"
      >
        {!isTelegram && (
          <div className="flex items-center gap-2 mb-4">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
              <ArrowLeft size={20} />
            </Button>
            <span className="text-sm text-muted-foreground">Retour</span>
          </div>
        )}

        {loading ? (
          <p className="text-muted-foreground text-center py-12">Chargement…</p>
        ) : !post ? (
          <p className="text-muted-foreground text-center py-12">Article introuvable.</p>
        ) : (
          <article>
            {post.cover_image_url && (
              <img src={post.cover_image_url} alt={post.title} className="w-full aspect-[16/9] object-cover rounded-xl mb-4" />
            )}
            <h1 className="font-display text-2xl font-bold neon-text mb-3">{post.title}</h1>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground mb-6">
              <span className="flex items-center gap-1"><User size={12} />{post.author_name}</span>
              <span className="flex items-center gap-1"><Calendar size={12} />{fmt(post.published_at)}</span>
              <span className="flex items-center gap-1"><Eye size={12} />{post.views_count ?? 0}</span>
            </div>
            {post.excerpt && (
              <p className="text-sm text-muted-foreground italic mb-4">{post.excerpt}</p>
            )}
            {splitBlogContent(post.content).map((seg, i) =>
              seg.type === "youtube" ? (
                <div key={i} className="relative w-full aspect-video my-4 overflow-hidden rounded-xl border border-border bg-black">
                  <iframe
                    className="absolute inset-0 h-full w-full"
                    src={`https://www.youtube-nocookie.com/embed/${seg.id}`}
                    title="Vidéo YouTube"
                    loading="lazy"
                    allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
              ) : (
                <div
                  key={i}
                  className="text-sm text-foreground leading-relaxed break-words [&>pre]:bg-muted/30 [&>pre]:p-3 [&>pre]:rounded-lg [&>pre]:my-3 [&>pre]:overflow-x-auto [&_a]:text-primary [&_a]:underline"
                  dangerouslySetInnerHTML={{ __html: markdownUser(seg.text) }}
                />
              ),
            )}
            <BlogComments postId={post.id} />
          </article>
        )}
      </div>
      {!bubbles && <ScrollToTopButton />}
      {!bubbles && <BottomNav activeTab="faq" onTabChange={handleTabChange} />}
    </div>
  );
};

export default BlogPostPage;
