import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, FileText, Plus, Pencil, Trash2, Eye, EyeOff, FolderTree, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import AdminBlogPostEditor from "@/components/AdminBlog/AdminBlogPostEditor";
import { BlogCategory, BlogPostSummary } from "@/lib/blog";

type SortKey = "recent" | "oldest" | "title_asc" | "title_desc" | "views_desc";
type StatusFilter = "all" | "published" | "draft";

const AdminBlogPosts = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const isDemo = user?.grade === "Demo Admin";
  const [posts, setPosts] = useState<(BlogPostSummary & { is_published: boolean })[]>([]);
  const [categories, setCategories] = useState<BlogCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortKey>("recent");


  const load = async () => {
    const token = localStorage.getItem("plugs_market_token");
    const [postsRes, catsRes] = await Promise.all([
      supabase.functions.invoke("admin-blog", { body: { action: "list_posts", session_token: token } }),
      supabase.functions.invoke("admin-blog", { body: { action: "list_categories", session_token: token } }),
    ]);
    if (postsRes.data?.success) setPosts(postsRes.data.items || []);
    if (catsRes.data?.success) setCategories(catsRes.data.items || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const pathOf = (catId: string | null): BlogCategory[] => {
    if (!catId) return [];
    const out: BlogCategory[] = [];
    let cur = catMap.get(catId);
    let guard = 0;
    while (cur && guard++ < 20) {
      out.unshift(cur);
      cur = cur.parent_id ? catMap.get(cur.parent_id) : undefined;
    }
    return out;
  };

  const remove = async (id: string) => {
    if (!confirm("Supprimer cet article ?")) return;
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", { body: { action: "delete_post", session_token: token, id } });
    if (!data?.success) { toast.error(data?.error || "Erreur"); return; }
    toast.success("Supprimé");
    load();
  };

  const togglePublish = async (p: { id: string; is_published: boolean }) => {
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", {
      body: { action: "update_post", session_token: token, id: p.id, is_published: !p.is_published },
    });
    if (!data?.success) { toast.error(data?.error || "Erreur"); return; }
    load();
  };

  if (editingId) {
    return <AdminBlogPostEditor postId={editingId === "new" ? null : editingId} onBack={() => { setEditingId(null); load(); }} />;
  }

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <FileText className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Articles</h2>
      </div>

      <Button onClick={() => setEditingId("new")} disabled={isDemo} className="w-full mb-4">
        <Plus size={16} className="mr-2" />Nouvel article
      </Button>

      {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> :
        posts.length === 0 ? <p className="text-sm text-muted-foreground">Aucun article.</p> :
        <ul className="space-y-3">
          {posts.map((p) => {
            const path = pathOf(p.category_id);
            return (
              <li key={p.id} className="rounded-xl bg-card card-neon-border p-3 space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded ${p.is_published ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"}`}>
                    {p.is_published ? "Publié" : "Brouillon"}
                  </span>
                  {path.length === 0 ? (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/50 text-muted-foreground flex items-center gap-1">
                      <FolderTree size={10} />Sans catégorie
                    </span>
                  ) : (
                    <div className="flex items-center gap-1 flex-wrap">
                      <FolderTree size={10} className="text-muted-foreground" />
                      {path.map((c, i) => (
                        <span key={c.id} className="flex items-center gap-1">
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded ${
                              i === path.length - 1
                                ? "bg-primary/15 text-primary border border-primary/30"
                                : "bg-muted/40 text-muted-foreground"
                            }`}
                          >
                            {c.name}
                          </span>
                          {i < path.length - 1 && <span className="text-[10px] text-muted-foreground">›</span>}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-foreground">{p.title}</h3>
                  {p.excerpt && <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{p.excerpt}</p>}
                </div>

                <div className="flex items-center gap-2 pt-1 border-t border-border/40">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 h-9"
                    onClick={() => togglePublish(p)}
                    disabled={isDemo}
                  >
                    {p.is_published ? <EyeOff size={14} className="mr-1.5" /> : <Eye size={14} className="mr-1.5" />}
                    {p.is_published ? "Masquer" : "Publier"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 h-9"
                    onClick={() => setEditingId(p.id)}
                  >
                    <Pencil size={14} className="mr-1.5" />Modifier
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 px-3 text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => remove(p.id)}
                    disabled={isDemo}
                    aria-label="Supprimer"
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      }
    </div>
  );
};

export default AdminBlogPosts;
