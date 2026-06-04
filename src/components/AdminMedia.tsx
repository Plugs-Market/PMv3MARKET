import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Image as ImageIcon, Video as VideoIcon, Loader2, RefreshCw, Trash2, FolderOpen, Download, FolderPlus, Plus, Album as AlbumIcon, Check, X, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import ImageLightbox from "@/components/ImageLightbox";
import { useAuth } from "@/hooks/useAuth";

interface MediaItem {
  bucket: string;
  path: string;
  name: string;
  url: string;
  type: "image" | "video";
  size: number | null;
  updated_at: string | null;
  created_at: string | null;
}

interface AlbumItem {
  id: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  count: number;
  created_at: string;
}

interface Props { onBack: () => void; }

const formatSize = (n: number | null) => {
  if (!n) return "—";
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} Ko`;
  return `${(n / (1024 * 1024)).toFixed(1)} Mo`;
};

const AdminMedia = ({ onBack }: Props) => {
  const { user } = useAuth();
  const isDemoAdmin = user?.grade === "Demo Admin";
  const [items, setItems] = useState<MediaItem[]>([]);
  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"image" | "video" | "albums">("image");
  const [bucketFilter, setBucketFilter] = useState<string>("__all__");
  const [lightbox, setLightbox] = useState<{ list: string[]; index: number } | null>(null);

  // Album dialogs
  const [createAlbumOpen, setCreateAlbumOpen] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState("");
  const [newAlbumDesc, setNewAlbumDesc] = useState("");
  const [creating, setCreating] = useState(false);

  const [addDialog, setAddDialog] = useState<{ item: MediaItem; selected: Set<string> } | null>(null);
  const [savingAdd, setSavingAdd] = useState(false);

  // Edit metadata dialog
  const [editDialog, setEditDialog] = useState<{ item: MediaItem; title: string; tags: string; description: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Album view
  const [openedAlbum, setOpenedAlbum] = useState<AlbumItem | null>(null);
  const [albumItems, setAlbumItems] = useState<MediaItem[]>([]);
  const [albumLoading, setAlbumLoading] = useState(false);

  const token = () => localStorage.getItem("plugs_market_token") || "";

  const load = async () => {
    setLoading(true);
    try {
      const [mediaRes, albumsRes] = await Promise.all([
        supabase.functions.invoke("admin-media", { body: { action: "list_all", session_token: token() } }),
        supabase.functions.invoke("admin-media", { body: { action: "list_albums", session_token: token() } }),
      ]);
      if (mediaRes.error || !mediaRes.data?.success) throw new Error(mediaRes.data?.error || mediaRes.error?.message || "Erreur");
      setItems(mediaRes.data.items || []);
      if (albumsRes.data?.success) setAlbums(albumsRes.data.albums || []);
    } catch (e: any) {
      toast.error(e.message || "Erreur de chargement");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const buckets = useMemo(() => Array.from(new Set(items.map((i) => i.bucket))).sort(), [items]);
  const filtered = useMemo(
    () => items.filter((i) => (tab === "image" || tab === "video") && i.type === tab && (bucketFilter === "__all__" || i.bucket === bucketFilter)),
    [items, tab, bucketFilter]
  );

  const openAt = (index: number) => {
    setLightbox({ list: filtered.map((i) => i.url), index });
  };

  const handleDownload = async (item: MediaItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const nav: any = navigator;
    try {
      const res = await fetch(item.url, { mode: "cors", cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const blob = await res.blob();
      const mime = blob.type || (item.type === "image" ? "image/jpeg" : "video/mp4");
      const file = new File([blob], item.name, { type: mime });
      if (isMobile && nav.canShare?.({ files: [file] })) {
        try {
          await nav.share({ files: [file], title: item.name });
          toast.success("Choisissez « Enregistrer l'image/vidéo » dans le menu");
          return;
        } catch (err: any) {
          if (err?.name === "AbortError") return;
        }
      }
      if (isMobile) {
        const blobUrl = URL.createObjectURL(blob);
        const win = window.open(blobUrl, "_blank");
        if (!win) window.location.href = item.url;
        toast.info("Appui long sur le média → « Ajouter aux Photos »", { duration: 5000 });
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        return;
      }
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = item.name;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      toast.success("Téléchargement lancé");
    } catch (err: any) {
      console.error("[AdminMedia] download error:", err);
      window.open(item.url, "_blank", "noopener");
      toast.error("Appui long sur le média ouvert pour l'enregistrer");
    }
  };

  const handleDelete = async (item: MediaItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDemoAdmin) return;
    if (!confirm(`Supprimer définitivement ${item.name} du cloud ?`)) return;
    try {
      const { data, error } = await supabase.functions.invoke("admin-media", {
        body: { action: "delete", session_token: token(), bucket: item.bucket, path: item.path },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      setItems((prev) => prev.filter((i) => !(i.bucket === item.bucket && i.path === item.path)));
      toast.success("Média supprimé du cloud");
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    }
  };

  const openAddToAlbum = async (item: MediaItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDemoAdmin) return;
    try {
      const { data } = await supabase.functions.invoke("admin-media", {
        body: { action: "get_media_albums", session_token: token(), bucket: item.bucket, path: item.path },
      });
      const selected = new Set<string>(data?.album_ids || []);
      setAddDialog({ item, selected });
    } catch {
      setAddDialog({ item, selected: new Set() });
    }
  };

  const toggleAlbumSelection = (id: string) => {
    if (!addDialog) return;
    const next = new Set(addDialog.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setAddDialog({ ...addDialog, selected: next });
  };

  const saveAddToAlbums = async () => {
    if (!addDialog) return;
    setSavingAdd(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-media", {
        body: {
          action: "set_media_albums",
          session_token: token(),
          bucket: addDialog.item.bucket,
          path: addDialog.item.path,
          album_ids: Array.from(addDialog.selected),
        },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      toast.success("Albums mis à jour");
      setAddDialog(null);
      // refresh album counts
      const { data: a } = await supabase.functions.invoke("admin-media", { body: { action: "list_albums", session_token: token() } });
      if (a?.success) setAlbums(a.albums || []);
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    } finally {
      setSavingAdd(false);
    }
  };

  const openEditMeta = async (item: MediaItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDemoAdmin) return;
    try {
      const { data } = await supabase.functions.invoke("admin-media", {
        body: { action: "get_metadata", session_token: token(), bucket: item.bucket, path: item.path },
      });
      const m = data?.metadata || {};
      setEditDialog({
        item,
        title: m.title || "",
        tags: Array.isArray(m.tags) ? m.tags.join(", ") : "",
        description: m.description || "",
      });
    } catch {
      setEditDialog({ item, title: "", tags: "", description: "" });
    }
  };

  const saveEditMeta = async () => {
    if (!editDialog) return;
    setSavingEdit(true);
    try {
      const tags = editDialog.tags.split(",").map((t) => t.trim()).filter(Boolean);
      const { data, error } = await supabase.functions.invoke("admin-media", {
        body: {
          action: "set_metadata",
          session_token: token(),
          bucket: editDialog.item.bucket,
          path: editDialog.item.path,
          title: editDialog.title || null,
          description: editDialog.description || null,
          tags,
        },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      toast.success("Informations enregistrées");
      setEditDialog(null);
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    } finally {
      setSavingEdit(false);
    }
  };

  const createAlbum = async () => {
    const name = newAlbumName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-media", {
        body: { action: "create_album", session_token: token(), name, description: newAlbumDesc || null },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      toast.success("Album créé");
      setCreateAlbumOpen(false);
      setNewAlbumName("");
      setNewAlbumDesc("");
      const { data: a } = await supabase.functions.invoke("admin-media", { body: { action: "list_albums", session_token: token() } });
      if (a?.success) setAlbums(a.albums || []);
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    } finally {
      setCreating(false);
    }
  };

  const deleteAlbum = async (a: AlbumItem) => {
    if (isDemoAdmin) return;
    if (!confirm(`Supprimer l'album "${a.name}" ? (les médias restent dans le cloud)`)) return;
    try {
      const { data, error } = await supabase.functions.invoke("admin-media", {
        body: { action: "delete_album", session_token: token(), album_id: a.id },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      setAlbums((prev) => prev.filter((x) => x.id !== a.id));
      toast.success("Album supprimé");
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    }
  };

  const openAlbum = async (a: AlbumItem) => {
    setOpenedAlbum(a);
    setAlbumLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-media", {
        body: { action: "list_album_items", session_token: token(), album_id: a.id },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      setAlbumItems(data.items || []);
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    } finally {
      setAlbumLoading(false);
    }
  };

  const removeFromAlbum = async (item: MediaItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!openedAlbum || isDemoAdmin) return;
    try {
      const { data, error } = await supabase.functions.invoke("admin-media", {
        body: { action: "remove_from_album", session_token: token(), album_id: openedAlbum.id, bucket: item.bucket, path: item.path },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      setAlbumItems((prev) => prev.filter((i) => !(i.bucket === item.bucket && i.path === item.path)));
      toast.success("Retiré de l'album");
    } catch (e: any) {
      toast.error(e.message || "Erreur");
    }
  };

  // ===== Album detail view =====
  if (openedAlbum) {
    return (
      <div className="px-4 py-6 pb-28 max-w-3xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={() => { setOpenedAlbum(null); setAlbumItems([]); }} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <AlbumIcon className="text-primary" size={24} />
          <div className="flex-1 min-w-0">
            <h2 className="font-display text-xl font-bold neon-text truncate">{openedAlbum.name}</h2>
            <p className="text-xs text-muted-foreground">{albumItems.length} média(s)</p>
          </div>
        </div>
        {albumLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
        ) : albumItems.length === 0 ? (
          <p className="text-center text-muted-foreground py-12">Album vide</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {albumItems.map((item, idx) => (
              <button
                key={`${item.bucket}/${item.path}`}
                onClick={() => setLightbox({ list: albumItems.map((i) => i.url), index: idx })}
                className="group relative aspect-square rounded-xl overflow-hidden border border-border bg-card/40 hover:border-primary/60 transition"
              >
                {item.type === "image" ? (
                  <img src={item.url} alt={item.name} loading="lazy" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <>
                    <video src={item.url} muted playsInline preload="metadata" className="w-full h-full object-cover bg-black" />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/30 pointer-events-none">
                      <VideoIcon className="text-white drop-shadow-lg" size={28} />
                    </div>
                  </>
                )}
                <div className="absolute top-2 right-2 flex gap-1.5">
                  <span
                    onClick={(e) => handleDownload(item, e)}
                    title="Enregistrer dans la pellicule"
                    className="p-2 rounded-full bg-primary/80 text-primary-foreground cursor-pointer hover:bg-primary shadow-md"
                  >
                    <Download size={16} />
                  </span>
                  {!isDemoAdmin && (
                    <>
                      <span
                        onClick={(e) => openEditMeta(item, e)}
                        title="Modifier les informations"
                        className="p-2 rounded-full bg-secondary text-secondary-foreground cursor-pointer hover:bg-secondary/80 shadow-md"
                      >
                        <Pencil size={16} />
                      </span>
                      <span
                        onClick={(e) => removeFromAlbum(item, e)}
                        title="Retirer de l'album"
                        className="p-2 rounded-full bg-destructive/80 text-destructive-foreground cursor-pointer hover:bg-destructive shadow-md"
                      >
                        <X size={16} />
                      </span>
                    </>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
        {lightbox && (
          <ImageLightbox images={lightbox.list} initialIndex={lightbox.index} onClose={() => setLightbox(null)} />
        )}
        {renderEditDialog()}
      </div>
    );
  }

  return (
    <div className="px-4 py-6 pb-28 max-w-3xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <FolderOpen className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Médias</h2>
        <Button variant="ghost" size="icon" onClick={load} disabled={loading}>
          {loading ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
        </Button>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
        <TabsList className="grid grid-cols-3 w-full mb-4">
          <TabsTrigger value="image" className="gap-1 text-xs">
            <ImageIcon size={14} /> Photos ({items.filter((i) => i.type === "image").length})
          </TabsTrigger>
          <TabsTrigger value="video" className="gap-1 text-xs">
            <VideoIcon size={14} /> Vidéos ({items.filter((i) => i.type === "video").length})
          </TabsTrigger>
          <TabsTrigger value="albums" className="gap-1 text-xs">
            <AlbumIcon size={14} /> Albums ({albums.length})
          </TabsTrigger>
        </TabsList>

        {(tab === "image" || tab === "video") && buckets.length > 1 && (
          <div className="flex flex-wrap gap-2 mb-4">
            <button
              onClick={() => setBucketFilter("__all__")}
              className={`text-xs px-3 py-1 rounded-full border transition ${
                bucketFilter === "__all__" ? "bg-primary/20 border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >Tous</button>
            {buckets.map((b) => (
              <button
                key={b}
                onClick={() => setBucketFilter(b)}
                className={`text-xs px-3 py-1 rounded-full border transition ${
                  bucketFilter === b ? "bg-primary/20 border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >{b}</button>
            ))}
          </div>
        )}

        <TabsContent value="image" className="mt-0">
          {renderMediaGrid()}
        </TabsContent>
        <TabsContent value="video" className="mt-0">
          {renderMediaGrid()}
        </TabsContent>

        <TabsContent value="albums" className="mt-0">
          {!isDemoAdmin && (
            <Button onClick={() => setCreateAlbumOpen(true)} className="w-full mb-4 gap-2">
              <FolderPlus size={16} /> Créer un nouvel album
            </Button>
          )}
          {loading ? (
            <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
          ) : albums.length === 0 ? (
            <p className="text-center text-muted-foreground py-12">Aucun album</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {albums.map((a) => (
                <button
                  key={a.id}
                  onClick={() => openAlbum(a)}
                  className="group relative aspect-square rounded-xl overflow-hidden border border-border bg-card/40 hover:border-primary/60 transition text-left"
                >
                  {a.cover_url ? (
                    <img src={a.cover_url} alt={a.name} loading="lazy" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-muted/30">
                      <AlbumIcon className="text-muted-foreground" size={40} />
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2">
                    <p className="text-xs text-white font-medium truncate">{a.name}</p>
                    <p className="text-[10px] text-white/70">{a.count} média(s)</p>
                  </div>
                  {!isDemoAdmin && (
                    <span
                      onClick={(e) => { e.stopPropagation(); deleteAlbum(a); }}
                      title="Supprimer l'album"
                      className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-destructive/80 text-destructive-foreground cursor-pointer hover:bg-destructive"
                    >
                      <Trash2 size={12} />
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {lightbox && (
        <ImageLightbox images={lightbox.list} initialIndex={lightbox.index} onClose={() => setLightbox(null)} />
      )}

      {/* Create album dialog */}
      <Dialog open={createAlbumOpen} onOpenChange={setCreateAlbumOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Nouvel album</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input placeholder="Nom de l'album" value={newAlbumName} onChange={(e) => setNewAlbumName(e.target.value)} autoFocus />
            <Textarea placeholder="Description (optionnel)" value={newAlbumDesc} onChange={(e) => setNewAlbumDesc(e.target.value)} rows={3} />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateAlbumOpen(false)}>Annuler</Button>
            <Button onClick={createAlbum} disabled={!newAlbumName.trim() || creating}>
              {creating ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Créer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add to album dialog */}
      <Dialog open={!!addDialog} onOpenChange={(o) => !o && setAddDialog(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Ajouter à des albums</DialogTitle></DialogHeader>
          <div className="space-y-2 max-h-[50vh] overflow-y-auto">
            {albums.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">Aucun album. Créez-en un d'abord depuis l'onglet Albums.</p>
            ) : (
              albums.map((a) => {
                const checked = addDialog?.selected.has(a.id) || false;
                return (
                  <button
                    key={a.id}
                    onClick={() => toggleAlbumSelection(a.id)}
                    className={`w-full flex items-center gap-3 p-2 rounded-lg border transition text-left ${
                      checked ? "border-primary bg-primary/10" : "border-border hover:border-primary/40"
                    }`}
                  >
                    <div className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 ${
                      checked ? "bg-primary border-primary" : "border-muted-foreground"
                    }`}>
                      {checked && <Check size={14} className="text-primary-foreground" />}
                    </div>
                    {a.cover_url ? (
                      <img src={a.cover_url} alt="" className="w-10 h-10 rounded object-cover" />
                    ) : (
                      <div className="w-10 h-10 rounded bg-muted/30 flex items-center justify-center">
                        <AlbumIcon size={16} className="text-muted-foreground" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{a.name}</p>
                      <p className="text-xs text-muted-foreground">{a.count} média(s)</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddDialog(null)}>Annuler</Button>
            <Button onClick={saveAddToAlbums} disabled={savingAdd || albums.length === 0}>
              {savingAdd ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {renderEditDialog()}
    </div>
  );

  function renderMediaGrid() {
    if (loading) {
      return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>;
    }
    if (filtered.length === 0) {
      return <p className="text-center text-muted-foreground py-12">Aucun média</p>;
    }
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {filtered.map((item, idx) => (
          <button
            key={`${item.bucket}/${item.path}`}
            onClick={() => openAt(idx)}
            className="group relative aspect-square rounded-xl overflow-hidden border border-border bg-card/40 hover:border-primary/60 transition"
          >
            {item.type === "image" ? (
              <img src={item.url} alt={item.name} loading="lazy" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <>
                <video src={item.url} muted playsInline preload="metadata" className="w-full h-full object-cover bg-black" />
                <div className="absolute inset-0 flex items-center justify-center bg-black/30 pointer-events-none">
                  <VideoIcon className="text-white drop-shadow-lg" size={28} />
                </div>
              </>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 text-left">
              <p className="text-[10px] text-white/90 truncate">{item.bucket}</p>
              <p className="text-[10px] text-white/60">{formatSize(item.size)}</p>
            </div>
            <div className="absolute top-2 right-2 flex flex-wrap gap-1.5 justify-end max-w-[80%]">
              <span
                onClick={(e) => handleDownload(item, e)}
                title="Enregistrer dans la pellicule"
                className="p-2 rounded-full bg-primary/80 text-primary-foreground cursor-pointer hover:bg-primary shadow-md"
              >
                <Download size={16} />
              </span>
              {!isDemoAdmin && (
                <>
                  <span
                    onClick={(e) => openAddToAlbum(item, e)}
                    title="Ajouter à un album"
                    className="p-2 rounded-full bg-accent text-accent-foreground cursor-pointer hover:bg-accent/80 shadow-md"
                  >
                    <FolderPlus size={16} />
                  </span>
                  <span
                    onClick={(e) => openEditMeta(item, e)}
                    title="Modifier les informations"
                    className="p-2 rounded-full bg-secondary text-secondary-foreground cursor-pointer hover:bg-secondary/80 shadow-md"
                  >
                    <Pencil size={16} />
                  </span>
                  <span
                    onClick={(e) => handleDelete(item, e)}
                    title="Supprimer définitivement du cloud"
                    className="p-2 rounded-full bg-destructive/80 text-destructive-foreground cursor-pointer hover:bg-destructive shadow-md"
                  >
                    <Trash2 size={16} />
                  </span>
                </>
              )}
            </div>
          </button>
        ))}
      </div>
    );
  }

  function renderEditDialog() {
    return (
      <Dialog open={!!editDialog} onOpenChange={(o) => !o && setEditDialog(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Informations du média</DialogTitle>
          </DialogHeader>
          {editDialog && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground truncate">{editDialog.item.name}</p>
              <div>
                <label className="text-xs font-medium mb-1 block">Titre</label>
                <Input
                  value={editDialog.title}
                  onChange={(e) => setEditDialog({ ...editDialog, title: e.target.value })}
                  placeholder="Titre du média"
                  maxLength={200}
                />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Tags (séparés par des virgules)</label>
                <Input
                  value={editDialog.tags}
                  onChange={(e) => setEditDialog({ ...editDialog, tags: e.target.value })}
                  placeholder="ex: produit, nature, été"
                />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Description (BBCode supporté)</label>
                <Textarea
                  value={editDialog.description}
                  onChange={(e) => setEditDialog({ ...editDialog, description: e.target.value })}
                  placeholder="[b]Gras[/b], [i]italique[/i], [url=https://...]lien[/url]..."
                  rows={6}
                  maxLength={5000}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditDialog(null)}>Annuler</Button>
            <Button onClick={saveEditMeta} disabled={savingEdit}>
              {savingEdit ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
};

export default AdminMedia;
