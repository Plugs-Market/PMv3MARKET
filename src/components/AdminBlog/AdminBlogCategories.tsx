import { useEffect, useState } from "react";
import { ArrowLeft, Folder, Plus, Trash2, Pencil, Save, X, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { BlogCategory, buildCategoryTree } from "@/lib/blog";
import CategoryCascader from "@/components/blog/CategoryCascader";

const AdminBlogCategories = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const isDemo = user?.grade === "Demo Admin";
  const [cats, setCats] = useState<BlogCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newParent, setNewParent] = useState<string>("");
  const [newDesc, setNewDesc] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editParent, setEditParent] = useState<string>("");
  const [editDesc, setEditDesc] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = async () => {
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", { body: { action: "list_categories", session_token: token } });
    if (data?.success) setCats(data.items || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const create = async () => {
    if (!newName.trim()) return;
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", {
      body: { action: "create_category", session_token: token, name: newName, parent_id: newParent || null, description: newDesc },
    });
    if (!data?.success) { toast.error(data?.error || "Erreur"); return; }
    toast.success("Catégorie créée");
    setNewName(""); setNewParent(""); setNewDesc(""); setShowAdd(false);
    load();
  };

  const startEdit = (c: BlogCategory) => {
    setEditing(c.id);
    setEditName(c.name);
    setEditParent(c.parent_id || "");
    setEditDesc(c.description || "");
  };

  const saveEdit = async () => {
    if (!editing) return;
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", {
      body: { action: "update_category", session_token: token, id: editing, name: editName, parent_id: editParent || null, description: editDesc },
    });
    if (!data?.success) { toast.error(data?.error || "Erreur"); return; }
    toast.success("Mise à jour");
    setEditing(null);
    load();
  };

  const remove = async (id: string) => {
    if (!confirm("Supprimer cette catégorie ? (les sous-catégories seront aussi supprimées)")) return;
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", { body: { action: "delete_category", session_token: token, id } });
    if (!data?.success) { toast.error(data?.error || "Erreur"); return; }
    toast.success("Supprimée");
    load();
  };

  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id); else next.add(id);
    setExpanded(next);
  };

  const renderNode = (n: BlogCategory & { children: BlogCategory[] }, depth = 0) => {
    const isOpen = expanded.has(n.id) || depth < 1;
    const isEditing = editing === n.id;
    return (
      <li key={n.id}>
        <div className="flex items-start gap-1 py-1" style={{ paddingLeft: depth * 12 }}>
          {n.children.length > 0 ? (
            <button onClick={() => toggle(n.id)} className="p-1 text-muted-foreground">
              <ChevronRight size={14} className={`transition-transform ${isOpen ? "rotate-90" : ""}`} />
            </button>
          ) : <span className="w-6" />}
          <Folder size={14} className="text-primary/70 mt-2 shrink-0" />
          {isEditing ? (
            <div className="flex-1 space-y-2 bg-muted/30 p-2 rounded-lg">
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Nom" />
              <select value={editParent} onChange={(e) => setEditParent(e.target.value)} className="w-full bg-background border border-border rounded-md px-2 py-1 text-sm">
                <option value="">— Racine —</option>
                {cats.filter((c) => c.id !== n.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <Textarea value={editDesc} onChange={(e) => setEditDesc(e.target.value)} placeholder="Description (optionnel)" rows={2} />
              <div className="flex gap-2">
                <Button size="sm" onClick={saveEdit} disabled={isDemo}><Save size={14} className="mr-1" />Enregistrer</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(null)}><X size={14} /></Button>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-between gap-2 py-1">
              <span className="text-sm text-foreground">{n.name}</span>
              <div className="flex gap-1">
                <button onClick={() => startEdit(n)} disabled={isDemo} className="text-muted-foreground hover:text-primary disabled:opacity-40">
                  <Pencil size={14} />
                </button>
                <button onClick={() => remove(n.id)} disabled={isDemo} className="text-muted-foreground hover:text-destructive disabled:opacity-40">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
        {n.children.length > 0 && isOpen && (
          <ul>{n.children.map((c) => renderNode(c as any, depth + 1))}</ul>
        )}
      </li>
    );
  };

  const tree = buildCategoryTree(cats);

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <Folder className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Catégories</h2>
      </div>

      <div className="mb-4">
        {showAdd ? (
          <div className="rounded-xl bg-card card-neon-border p-3 space-y-2">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nom de la catégorie" />
            <select value={newParent} onChange={(e) => setNewParent(e.target.value)} className="w-full bg-background border border-border rounded-md px-2 py-2 text-sm">
              <option value="">— Racine (catégorie principale) —</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Textarea value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Description (optionnel)" rows={2} />
            <div className="flex gap-2">
              <Button onClick={create} disabled={isDemo}>Créer</Button>
              <Button variant="ghost" onClick={() => { setShowAdd(false); setNewName(""); setNewParent(""); setNewDesc(""); }}>Annuler</Button>
            </div>
          </div>
        ) : (
          <Button onClick={() => setShowAdd(true)} disabled={isDemo} className="w-full">
            <Plus size={16} className="mr-2" />Nouvelle catégorie
          </Button>
        )}
      </div>

      <div className="rounded-xl bg-card card-neon-border p-3">
        {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> :
          tree.length === 0 ? <p className="text-sm text-muted-foreground">Aucune catégorie.</p> :
          <ul>{tree.map((n) => renderNode(n as any))}</ul>
        }
      </div>
    </div>
  );
};

export default AdminBlogCategories;
