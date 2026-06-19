import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Folder, Plus, Trash2, Pencil, Save, X, ChevronRight, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { BlogCategory } from "@/lib/blog";
import CategoryCascader from "@/components/blog/CategoryCascader";
import { useDragReorder } from "@/hooks/useDragReorder";

type CatNode = BlogCategory & { children: CatNode[] };

function buildSortedTree(cats: BlogCategory[]): CatNode[] {
  const map = new Map<string, CatNode>();
  cats.forEach((c) => map.set(c.id, { ...c, children: [] }));
  const roots: CatNode[] = [];
  map.forEach((c) => {
    if (c.parent_id && map.has(c.parent_id)) {
      map.get(c.parent_id)!.children.push(c);
    } else {
      roots.push(c);
    }
  });
  const sortFn = (a: CatNode, b: CatNode) =>
    (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name);
  const sortRec = (arr: CatNode[]) => {
    arr.sort(sortFn);
    arr.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return roots;
}

interface RowProps {
  node: CatNode;
  depth: number;
  isDemo: boolean;
  expanded: Set<string>;
  toggle: (id: string) => void;
  editing: string | null;
  editName: string;
  setEditName: (v: string) => void;
  editParent: string;
  setEditParent: (v: string) => void;
  editDesc: string;
  setEditDesc: (v: string) => void;
  cats: BlogCategory[];
  startEdit: (c: BlogCategory) => void;
  cancelEdit: () => void;
  saveEdit: () => void;
  remove: (id: string) => void;
  onReorderSiblings: (parentId: string | null, orderedIds: string[]) => void;
}

const SiblingList = ({
  nodes,
  depth,
  parentId,
  ...row
}: { nodes: CatNode[]; depth: number; parentId: string | null } & Omit<RowProps, "node">) => {
  const drag = useDragReorder<CatNode>(nodes, async (reordered) => {
    row.onReorderSiblings(parentId, reordered.map((n) => n.id));
  });

  return (
    <ul ref={drag.listRef as React.RefObject<HTMLDivElement> & React.RefObject<HTMLUListElement>} className="space-y-1.5">
      {drag.orderedItems.map((n, index) => {
        const isOpen = row.expanded.has(n.id);
        const isEditing = row.editing === n.id;
        const draggable = !row.isDemo && !isEditing;
        return (
          <li key={n.id} style={{ paddingLeft: depth * 14 }}>
            <div
              data-drag-item
              draggable={draggable}
              onDragStart={() => drag.onDragStart(index)}
              onDragOver={(e) => drag.onDragOver(e, index)}
              onDrop={() => drag.onDrop(index)}
              onDragEnd={drag.onDragEnd}
              onTouchStart={(e) => draggable && drag.onTouchStart(e, index)}
              onTouchMove={drag.onTouchMove}
              onTouchEnd={drag.onTouchEnd}
              className={`flex items-center gap-2 px-2 py-2.5 rounded-lg bg-muted/20 hover:bg-muted/30 border border-border/40 transition-all ${
                drag.dragIndex === index ? "opacity-50 scale-[0.99]" : ""
              } ${drag.overIndex === index && drag.dragIndex !== index ? "ring-2 ring-primary" : ""}`}
            >
              {draggable && (
                <span className="shrink-0 p-1.5 -m-1.5 text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing touch-none">
                  <GripVertical size={18} />
                </span>
              )}
              {n.children.length > 0 ? (
                <button onClick={() => row.toggle(n.id)} className="shrink-0 p-1 text-muted-foreground hover:text-foreground">
                  <ChevronRight size={16} className={`transition-transform ${isOpen ? "rotate-90" : ""}`} />
                </button>
              ) : <span className="w-6 shrink-0" />}
              <Folder size={16} className="text-primary/70 shrink-0" />

              {isEditing ? (
                <div className="flex-1 space-y-2 bg-card p-2 rounded-md">
                  <Input value={row.editName} onChange={(e) => row.setEditName(e.target.value)} placeholder="Nom" />
                  <CategoryCascader
                    categories={row.cats}
                    value={row.editParent}
                    onChange={row.setEditParent}
                    excludeId={n.id}
                    rootLabel="— Racine —"
                  />
                  <Textarea value={row.editDesc} onChange={(e) => row.setEditDesc(e.target.value)} placeholder="Description (optionnel)" rows={2} />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={row.saveEdit} disabled={row.isDemo}><Save size={14} className="mr-1" />Enregistrer</Button>
                    <Button size="sm" variant="ghost" onClick={row.cancelEdit}><X size={14} /></Button>
                  </div>
                </div>
              ) : (
                <>
                  <span className="flex-1 text-sm text-foreground truncate">{n.name}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0"
                    onClick={() => row.startEdit(n)}
                    disabled={row.isDemo}
                    aria-label="Modifier"
                  >
                    <Pencil size={15} />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                    onClick={() => row.remove(n.id)}
                    disabled={row.isDemo}
                    aria-label="Supprimer"
                  >
                    <Trash2 size={15} />
                  </Button>
                </>
              )}
            </div>
            {n.children.length > 0 && isOpen && (
              <div className="mt-1.5">
                <SiblingList nodes={n.children} depth={depth + 1} parentId={n.id} {...row} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

type RootBlocksProps = Omit<RowProps, "node"> & { roots: CatNode[] };

const RootBlocks = ({ roots, ...row }: RootBlocksProps) => {
  const drag = useDragReorder<CatNode>(roots, async (reordered) => {
    row.onReorderSiblings(null, reordered.map((n) => n.id));
  });

  return (
    <div ref={drag.listRef} className="space-y-3">
      {drag.orderedItems.map((root, index) => {
        const isOpen = row.expanded.has(root.id);
        const isEditing = row.editing === root.id;
        const draggable = !row.isDemo && !isEditing;
        return (
          <div
            key={root.id}
            data-drag-item
            draggable={draggable}
            onDragStart={() => drag.onDragStart(index)}
            onDragOver={(e) => drag.onDragOver(e, index)}
            onDrop={() => drag.onDrop(index)}
            onDragEnd={drag.onDragEnd}
            onTouchStart={(e) => draggable && drag.onTouchStart(e, index)}
            onTouchMove={drag.onTouchMove}
            onTouchEnd={drag.onTouchEnd}
            className={`rounded-xl bg-card card-neon-border p-3 transition-all ${
              drag.dragIndex === index ? "opacity-50 scale-[0.99]" : ""
            } ${drag.overIndex === index && drag.dragIndex !== index ? "ring-2 ring-primary" : ""}`}
          >
            {/* Root header */}
            <div className="flex items-center gap-2">
              {draggable && (
                <span className="shrink-0 p-1.5 -m-1.5 text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing touch-none">
                  <GripVertical size={18} />
                </span>
              )}
              {root.children.length > 0 ? (
                <button onClick={() => row.toggle(root.id)} className="shrink-0 p-1 text-muted-foreground hover:text-foreground">
                  <ChevronRight size={16} className={`transition-transform ${isOpen ? "rotate-90" : ""}`} />
                </button>
              ) : <span className="w-6 shrink-0" />}
              <Folder size={18} className="text-primary shrink-0" />
              {isEditing ? (
                <div className="flex-1 space-y-2 bg-muted/20 p-2 rounded-md">
                  <Input value={row.editName} onChange={(e) => row.setEditName(e.target.value)} placeholder="Nom" />
                  <CategoryCascader
                    categories={row.cats}
                    value={row.editParent}
                    onChange={row.setEditParent}
                    excludeId={root.id}
                    rootLabel="— Racine —"
                  />
                  <Textarea value={row.editDesc} onChange={(e) => row.setEditDesc(e.target.value)} placeholder="Description (optionnel)" rows={2} />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={row.saveEdit} disabled={row.isDemo}><Save size={14} className="mr-1" />Enregistrer</Button>
                    <Button size="sm" variant="ghost" onClick={row.cancelEdit}><X size={14} /></Button>
                  </div>
                </div>
              ) : (
                <>
                  <span className="flex-1 text-sm font-semibold text-foreground truncate">{root.name}</span>
                  <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => row.startEdit(root)} disabled={row.isDemo} aria-label="Modifier">
                    <Pencil size={15} />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => row.remove(root.id)} disabled={row.isDemo} aria-label="Supprimer">
                    <Trash2 size={15} />
                  </Button>
                </>
              )}
            </div>

            {/* Children inside the block */}
            {root.children.length > 0 && isOpen && (
              <div className="mt-3 pt-3 border-t border-border/40">
                <SiblingList nodes={root.children} depth={0} parentId={root.id} {...row} />
              </div>
            )}
          </div>
        );
      })}
      <p className="text-[10px] text-muted-foreground pl-1">
        Astuce : glissez l'icône <GripVertical size={10} className="inline" /> (ou maintenez sur mobile) pour réordonner.
      </p>
    </div>
  );
};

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
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const onReorderSiblings = async (_parentId: string | null, orderedIds: string[]) => {
    // Optimistic: update sort_order locally so the tree re-sorts immediately
    setCats((prev) => {
      const orderMap = new Map(orderedIds.map((id, i) => [id, i] as const));
      return prev.map((c) => orderMap.has(c.id) ? { ...c, sort_order: orderMap.get(c.id)! } : c);
    });
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-blog", {
      body: { action: "reorder_categories", session_token: token, items: orderedIds },
    });
    if (!data?.success) {
      toast.error(data?.error || "Erreur de réorganisation");
      load();
    }
  };

  const tree = useMemo(() => buildSortedTree(cats), [cats]);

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

      {loading ? (
        <div className="rounded-xl bg-card card-neon-border p-3">
          <p className="text-sm text-muted-foreground">Chargement…</p>
        </div>
      ) : tree.length === 0 ? (
        <div className="rounded-xl bg-card card-neon-border p-3">
          <p className="text-sm text-muted-foreground">Aucune catégorie.</p>
        </div>
      ) : (
        <RootBlocks
          roots={tree}
          isDemo={isDemo}
          expanded={expanded}
          toggle={toggle}
          editing={editing}
          editName={editName}
          setEditName={setEditName}
          editParent={editParent}
          setEditParent={setEditParent}
          editDesc={editDesc}
          setEditDesc={setEditDesc}
          cats={cats}
          startEdit={startEdit}
          cancelEdit={() => setEditing(null)}
          saveEdit={saveEdit}
          remove={remove}
          onReorderSiblings={onReorderSiblings}
        />
      )}
    </div>
  );
};

export default AdminBlogCategories;
