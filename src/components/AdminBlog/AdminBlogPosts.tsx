import { useEffect, useState } from "react";
import { ArrowLeft, FileText, Plus, Pencil, Trash2, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import AdminBlogPostEditor from "@/components/AdminBlog/AdminBlogPostEditor";
import { BlogPostSummary } from "@/lib/blog";

const AdminBlogPosts = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const isDemo = user?.grade === "Demo Admin";
  const [posts, setPosts] = useState<(BlogPostSummary & { is_published: boolean })[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);

  const load = async () => {
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", { body: { action: "list_posts", session_token: token } });
    if (data?.success) setPosts(data.items || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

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
        <ul className="space-y-2">
          {posts.map((p) => (
            <li key={p.id} className="rounded-xl bg-card card-neon-border p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${p.is_published ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"}`}>
                      {p.is_published ? "Publié" : "Brouillon"}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-foreground truncate">{p.title}</h3>
                  {p.excerpt && <p className="text-xs text-muted-foreground line-clamp-2">{p.excerpt}</p>}
                </div>
                <div className="flex flex-col gap-1">
                  <button onClick={() => togglePublish(p)} disabled={isDemo} className="text-muted-foreground hover:text-primary disabled:opacity-40">
                    {p.is_published ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button onClick={() => setEditingId(p.id)} className="text-muted-foreground hover:text-primary">
                    <Pencil size={14} />
                  </button>
                  <button onClick={() => remove(p.id)} disabled={isDemo} className="text-muted-foreground hover:text-destructive disabled:opacity-40">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      }
    </div>
  );
};

export default AdminBlogPosts;
