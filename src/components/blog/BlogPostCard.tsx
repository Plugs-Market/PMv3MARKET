import { Link } from "react-router-dom";
import { Eye, Calendar } from "lucide-react";
import { BlogPostSummary } from "@/lib/blog";

const fmtDate = (s: string | null) => {
  if (!s) return "";
  try { return new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }); }
  catch { return ""; }
};

const BlogPostCard = ({ post }: { post: BlogPostSummary }) => (
  <Link
    to={`/blog/p/${post.slug}`}
    className="block rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow overflow-hidden"
  >
    {post.cover_image_url && (
      <div className="aspect-[16/9] bg-muted overflow-hidden">
        <img src={post.cover_image_url} alt={post.title} className="w-full h-full object-cover" loading="lazy" />
      </div>
    )}
    <div className="p-4">
      <h3 className="font-display text-base font-semibold text-foreground line-clamp-2">{post.title}</h3>
      {post.excerpt && <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{post.excerpt}</p>}
      <div className="flex items-center gap-3 mt-3 text-xs text-muted-foreground">
        <span>{post.author_name}</span>
        <span className="flex items-center gap-1"><Calendar size={12} /> {fmtDate(post.published_at)}</span>
        <span className="flex items-center gap-1 ml-auto"><Eye size={12} /> {post.views_count ?? 0}</span>
      </div>
    </div>
  </Link>
);

export default BlogPostCard;
