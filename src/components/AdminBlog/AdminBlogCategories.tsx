import { useEffect, useState } from "react";
import { ArrowLeft, Folder, Plus, Trash2, Pencil, Save, X, ChevronRight, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { BlogCategory, buildCategoryTree } from "@/lib/blog";
import CategoryCascader from "@/components/blog/CategoryCascader";
import { useDragReorder } from "@/hooks/useDragReorder";

type CatNode = BlogCategory & { children: CatNode[] };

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

  const handleReorder = async (reordered: CatNode[]) => {
    // Optimistic local update for sibling group
    const ids = reordered.map((n) => n.id);
    setCats((prev) => {
      const map = new Map(prev.map((c, i) => [c.id, i] as const));
      const orderMap = new Map(ids.map((id, i) => [id, i] as const));
      // Update sort_order locally for affected ids
      return prev.map((c) => orderMap.has(c.id) ? { ...c, sort_order: orderMap.get(c.id) } : c);
    });
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", {
      body: { action: "reorder_categories", session_token: token, items: ids },
    });
    if (!data?.success) {
      toast.error(data?.error || "Erreur de réorganisation");
      load();
    }
  };

  const SiblingList = ({ nodes, depth }: { nodes: CatNode[]; depth: number }) => {
    const drag = useDragReorder<CatNode>(nodes, handleReorder);
    return (
      <ul ref={drag.listRef as any}>
        {drag.orderedItems.map((n, index) => {
          const isOpen = expanded.has(n.id);
          const isEditing = editing === n.id;
          return (
            <li
              key={n.id}
              data-drag-item
              draggable={!isDemo && !isEditing}
              onDragStart={() => drag.onDragStart(index)}
              onDragOver={(e) => drag.onDragOver(e, index)}
              onDrop={() => drag.onDrop(index)}
              onDragEnd={drag.onDragEnd}
              onTouchStart={(e) => !isDemo && !isEditing && drag.onTouchStart(e, index)}
              onTouchMove={drag.onTouchMove}
              onTouchEnd={drag.onTouchEnd}
              className={`transition-all rounded-md ${
                drag.dragIndex === index ? "opacity-50 scale-[0.99]" : ""
              } ${drag.overIndex === index && drag.dragIndex !== index ? "ring-2 ring-primary" : ""}`}
            >
              <div className="flex items-start gap-1 py-1" style={{ paddingLeft: depth * 12 }}>
                {!isDemo && !isEditing && (
                  <span className="p-1 text-muted-foreground cursor-grab active:cursor-grabbing touch-none mt-1">
                    <GripVertical size={14} />
                  </span>
                )}
                {n.children.length > 0 ? (
                  <button onClick={() => toggle(n.id)} className="p-1 text-muted-foreground">
                    <ChevronRight size={14} className={`transition-transform ${isOpen ? "rotate-90" : ""}`} />
                  </button>
                ) : <span className="w-6" />}
                <Folder size={14} className="text-primary/70 mt-2 shrink-0" />
                {isEditing ? (
                  <div className="flex-1 space-y-2 bg-muted/30 p-2 rounded-lg">
                    <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Nom" />
                    <CategoryCascader
                      categories={cats}
                      value={editParent}
                      onChange={setEditParent}
                      excludeId={n.id}
                      rootLabel="— Racine —"
                    />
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
                <SiblingList nodes={n.children} depth={depth + 1} />
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  const tree = buildCategoryTree(cats) as CatNode[];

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
            <CategoryCascader
              categories={cats}
              value={newParent}
              onChange={setNewParent}
              rootLabel="— Racine (catégorie principale) —"
            />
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
          <SiblingList nodes={tree} depth={0} />
        }
        {!loading && tree.length > 0 && (
          <p className="text-[10px] text-muted-foreground mt-2 pl-2">
            Astuce : maintenez l'icône <GripVertical size={10} className="inline" /> ou glissez pour réordonner.
          </p>
        )}
      </div>
    </div>
  );
};

export default AdminBlogCategories;
