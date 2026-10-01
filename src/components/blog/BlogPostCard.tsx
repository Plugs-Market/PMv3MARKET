import { blogBase } from "@/themes/bubbles/preview";
import { Link } from "@/lib/router-compat";
import { Eye, Calendar } from "lucide-react";
import { BlogPostSummary } from "@/lib/blog";

const fmtDate = (s: string | null) => {
  if (!s) return "";
  try { return new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }); }
  catch { return ""; }
};

const BlogPostCard = ({ post }: { post: BlogPostSummary }) => (
  <Link
    to={`${blogBase(typeof window !== "undefined" ? window.location.pathname : "/blog")}/p/${post.slug}`}
    className="flex flex-col h-full rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow overflow-hidden"
  >
    {post.cover_image_url ? (
      <div className="aspect-[16/9] bg-muted overflow-hidden shrink-0">
        <img src={post.cover_image_url} alt={post.title} className="w-full h-full object-cover" loading="lazy" />
      </div>
    ) : (
      <div className="aspect-[16/9] bg-muted shrink-0" />
    )}
    <div className="flex flex-col flex-1 p-4">
      <div className="flex-1 min-h-0">
        <h3 className="font-display text-base font-semibold text-foreground line-clamp-2 min-h-[2.75rem]">{post.title}</h3>
        {post.excerpt ? (
          <p className="text-sm text-muted-foreground mt-1 line-clamp-2 min-h-[2.5rem]">{post.excerpt}</p>
        ) : (
          <p className="text-sm text-muted-foreground mt-1 line-clamp-2 min-h-[2.5rem]" />
        )}
      </div>
      <div className="flex items-center gap-3 mt-3 text-xs text-muted-foreground pt-2 border-t border-border/30">
        <span className="truncate max-w-[30%]">{post.author_name}</span>
        <span className="flex items-center gap-1 shrink-0"><Calendar size={12} /> {fmtDate(post.published_at)}</span>
        <span className="flex items-center gap-1 ml-auto shrink-0"><Eye size={12} /> {post.views_count ?? 0}</span>
      </div>
    </div>
  </Link>
);

export default BlogPostCard;
