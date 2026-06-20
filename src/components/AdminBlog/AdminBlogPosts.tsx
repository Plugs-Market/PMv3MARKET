import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, FileText, Plus, Pencil, Trash2, Eye, EyeOff, FolderTree, Search, X, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import AdminBlogPostEditor from "@/components/AdminBlog/AdminBlogPostEditor";
import CategoryCascader from "@/components/blog/CategoryCascader";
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

  const descendantIds = useMemo(() => {
    if (categoryFilter === "all" || categoryFilter === "none") return null;
    const ids = new Set<string>([categoryFilter]);
    let added = true;
    while (added) {
      added = false;
      for (const c of categories) {
        if (c.parent_id && ids.has(c.parent_id) && !ids.has(c.id)) {
          ids.add(c.id);
          added = true;
        }
      }
    }
    return ids;
  }, [categories, categoryFilter]);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const ts = (p: any) => {
      const v = p.published_at || p.created_at || p.updated_at;
      return v ? new Date(v).getTime() : 0;
    };
    let out = posts.filter((p) => {
      if (statusFilter === "published" && !p.is_published) return false;
      if (statusFilter === "draft" && p.is_published) return false;
      if (categoryFilter === "none" && p.category_id) return false;
      if (descendantIds && (!p.category_id || !descendantIds.has(p.category_id))) return false;
      if (q) {
        const hay = `${p.title} ${p.excerpt || ""} ${p.slug || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    switch (sortBy) {
      case "oldest": out = [...out].sort((a, b) => ts(a) - ts(b)); break;
      case "title_asc": out = [...out].sort((a, b) => a.title.localeCompare(b.title, "fr")); break;
      case "title_desc": out = [...out].sort((a, b) => b.title.localeCompare(a.title, "fr")); break;
      case "views_desc": out = [...out].sort((a, b) => (b.views_count || 0) - (a.views_count || 0)); break;
      case "recent":
      default: out = [...out].sort((a, b) => ts(b) - ts(a)); break;
    }
    return out;
  }, [posts, search, statusFilter, categoryFilter, descendantIds, sortBy]);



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

      {/* Recherche + filtres */}
      <div className="rounded-2xl bg-card/40 border border-border/60 p-3 space-y-3 mb-4">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Rechercher par titre, extrait ou slug..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-secondary border border-border text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Effacer la recherche"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Statut + Tri */}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wide text-muted-foreground">Statut</label>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
              <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous</SelectItem>
                <SelectItem value="published">Publiés</SelectItem>
                <SelectItem value="draft">Brouillons</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wide text-muted-foreground">Trier par</label>
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
              <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">Plus récents</SelectItem>
                <SelectItem value="oldest">Plus anciens</SelectItem>
                <SelectItem value="title_asc">Titre A→Z</SelectItem>
                <SelectItem value="title_desc">Titre Z→A</SelectItem>
                <SelectItem value="views_desc">Vues décroissantes</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Catégorie : ligne dédiée avec sélection hiérarchique */}
        <div className="space-y-2">
          <label className="text-[10px] uppercase tracking-wide text-muted-foreground">Catégorie</label>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter("all")}
              className={`text-[11px] px-2.5 py-1 rounded-full border transition ${
                categoryFilter === "all"
                  ? "bg-primary/20 border-primary/50 text-primary"
                  : "bg-secondary border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              Toutes
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter("none")}
              className={`text-[11px] px-2.5 py-1 rounded-full border transition ${
                categoryFilter === "none"
                  ? "bg-primary/20 border-primary/50 text-primary"
                  : "bg-secondary border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              Sans catégorie
            </button>
          </div>
          <CategoryCascader
            categories={categories}
            value={categoryFilter !== "all" && categoryFilter !== "none" ? categoryFilter : ""}
            onChange={(id) => setCategoryFilter(id || "all")}
            rootLabel="— Toutes catégories —"
          />
          {categoryFilter !== "all" && categoryFilter !== "none" && (
            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
              <FolderTree size={11} className="text-muted-foreground" />
              {pathOf(categoryFilter).map((c, i, arr) => (
                <span key={c.id} className="flex items-center gap-1">
                  <span className={`px-1.5 py-0.5 rounded ${i === arr.length - 1 ? "bg-primary/15 text-primary border border-primary/30" : "bg-muted/40 text-muted-foreground"}`}>
                    {c.name}
                  </span>
                  {i < arr.length - 1 && <span className="text-muted-foreground">›</span>}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-border/40">
          <p className="text-[11px] text-muted-foreground">
            {filteredPosts.length} / {posts.length} article{posts.length > 1 ? "s" : ""}
          </p>
          {(search || statusFilter !== "all" || categoryFilter !== "all" || sortBy !== "recent") && (
            <button
              type="button"
              onClick={() => { setSearch(""); setStatusFilter("all"); setCategoryFilter("all"); setSortBy("recent"); }}
              className="text-[11px] text-muted-foreground hover:text-primary flex items-center gap-1"
            >
              <RotateCcw size={11} />Réinitialiser
            </button>
          )}
        </div>
      </div>

      {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> :
        filteredPosts.length === 0 ? <p className="text-sm text-muted-foreground">Aucun article ne correspond aux filtres.</p> :
        <ul className="space-y-3">
          {filteredPosts.map((p) => {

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
