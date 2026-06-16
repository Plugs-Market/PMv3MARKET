import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, ImageIcon, Video, Check, Search, FolderOpen } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export interface MediaLibraryItem {
  bucket: string;
  path: string;
  name: string;
  url: string;
  type: "image" | "video";
}

interface Album {
  id: string;
  name: string;
  count: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Type de média acceptés. Défaut: tout. */
  accept?: "image" | "video" | "all";
  /** Multi-sélection. Défaut: true. */
  multiple?: boolean;
  /** Nombre max sélectionnable (multiple uniquement). */
  max?: number;
  onSelect: (items: MediaLibraryItem[]) => void;
}

/**
 * Sélecteur de médias depuis la bibliothèque admin (Edge function `admin-media`).
 * L'accès est protégé serveur-side (admin / demo admin uniquement).
 * UI unifiée : tabs type + filtre album + recherche dans toutes les pages admin.
 */
export default function MediaLibraryPicker({
  open,
  onClose,
  accept = "all",
  multiple = true,
  max = 9,
  onSelect,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<MediaLibraryItem[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  /** Map "bucket::path" -> Set<album_id> */
  const [itemAlbums, setItemAlbums] = useState<Record<string, Set<string>>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "image" | "video">(accept === "all" ? "all" : accept);
  const [albumFilter, setAlbumFilter] = useState<string>("all");
  const [picked, setPicked] = useState<Record<string, MediaLibraryItem>>({});

  useEffect(() => {
    if (!open) return;
    setPicked({});
    setAlbumFilter("all");
    setSearch("");
    // Auto-filtre : aligne le filtre type sur la contrainte `accept` à chaque ouverture.
    // Évite de garder l'onglet "Images" actif quand on rouvre le picker avec accept="video", etc.
    setFilter(accept === "all" ? "all" : accept);
    setLoading(true);
    (async () => {
      const token = localStorage.getItem("plugs_market_token");
      if (!token) { toast.error("Non authentifié"); setLoading(false); onClose(); return; }
      try {
        const [mediaRes, albumsRes] = await Promise.all([
          supabase.functions.invoke("admin-media", { body: { action: "list_all", session_token: token } }),
          supabase.functions.invoke("admin-media", { body: { action: "list_albums", session_token: token } }),
        ]);
        if (mediaRes.error || !mediaRes.data?.success) {
          toast.error(mediaRes.data?.error || "Bibliothèque indisponible");
          onClose();
          return;
        }
        const all: MediaLibraryItem[] = (mediaRes.data.items || []).map((it: any) => ({
          bucket: it.bucket, path: it.path, name: it.name, url: it.url, type: it.type,
        }));
        setItems(all);

        if (albumsRes.data?.success && Array.isArray(albumsRes.data.albums)) {
          const albs: Album[] = albumsRes.data.albums.map((a: any) => ({
            id: a.id, name: a.name, count: a.count || 0,
          }));
          setAlbums(albs);

          // Récupère le mapping items <-> albums (en parallèle pour chaque album).
          const entries = await Promise.all(
            albs.map(async (a) => {
              const r = await supabase.functions.invoke("admin-media", {
                body: { action: "list_album_items", session_token: token, album_id: a.id },
              });
              const list = (r.data?.items || []) as Array<{ bucket: string; path: string }>;
              return [a.id, list] as const;
            })
          );
          const map: Record<string, Set<string>> = {};
          for (const [albumId, list] of entries) {
            for (const it of list) {
              const k = `${it.bucket}::${it.path}`;
              if (!map[k]) map[k] = new Set();
              map[k].add(albumId);
            }
          }
          setItemAlbums(map);
        }
      } catch {
        toast.error("Erreur réseau");
        onClose();
      } finally { setLoading(false); }
    })();
  }, [open]);

  const key = (i: MediaLibraryItem) => `${i.bucket}::${i.path}`;

  const filtered = useMemo(() => {
    let arr = items;
    if (accept !== "all") arr = arr.filter((i) => i.type === accept);
    if (filter !== "all") arr = arr.filter((i) => i.type === filter);
    if (albumFilter !== "all") {
      if (albumFilter === "__none__") {
        arr = arr.filter((i) => !itemAlbums[key(i)]);
      } else {
        arr = arr.filter((i) => itemAlbums[key(i)]?.has(albumFilter));
      }
    }
    const q = search.trim().toLowerCase();
    if (q) arr = arr.filter((i) => i.name.toLowerCase().includes(q) || i.path.toLowerCase().includes(q));
    return arr;
  }, [items, accept, filter, albumFilter, itemAlbums, search]);

  const isPicked = (i: MediaLibraryItem) => !!picked[key(i)];
  const pickedCount = Object.keys(picked).length;

  const toggle = (i: MediaLibraryItem) => {
    if (!multiple) {
      setPicked({ [key(i)]: i });
      return;
    }
    const k = key(i);
    setPicked((prev) => {
      const next = { ...prev };
      if (next[k]) {
        delete next[k];
      } else {
        if (Object.keys(next).length >= max) {
          toast.warning(`Maximum ${max} médias`);
          return prev;
        }
        next[k] = i;
      }
      return next;
    });
  };

  const confirm = () => {
    const arr = Object.values(picked);
    if (arr.length === 0) { toast.warning("Aucun média sélectionné"); return; }
    onSelect(arr);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Bibliothèque de médias</DialogTitle>
          <DialogDescription>
            Choisissez {multiple ? `jusqu'à ${max} médias` : "un média"} déjà uploadé sur votre boutique.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher…" className="pl-9" />
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            {accept === "all" && (
              <Tabs value={filter} onValueChange={(v) => setFilter(v as any)} className="shrink-0">
                <TabsList>
                  <TabsTrigger value="all">Tout</TabsTrigger>
                  <TabsTrigger value="image"><ImageIcon size={14} className="mr-1" />Images</TabsTrigger>
                  <TabsTrigger value="video"><Video size={14} className="mr-1" />Vidéos</TabsTrigger>
                </TabsList>
              </Tabs>
            )}

            <Select value={albumFilter} onValueChange={(v) => setAlbumFilter(v)}>
              <SelectTrigger className="flex-1 sm:max-w-[260px]">
                <FolderOpen size={14} className="mr-1 shrink-0" />
                <SelectValue placeholder="Tous les albums" />
              </SelectTrigger>
              <SelectContent className="z-[100]" position="popper">
                <SelectItem value="all">Tous les albums</SelectItem>
                <SelectItem value="__none__">Sans album</SelectItem>
                {albums.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name} ({a.count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto -mx-2 px-2">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="animate-spin mr-2" size={18} /> Chargement…
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-16 text-sm text-muted-foreground">Aucun média.</div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {filtered.map((it) => {
                const sel = isPicked(it);
                return (
                  <button
                    type="button"
                    key={key(it)}
                    onClick={() => toggle(it)}
                    className={cn(
                      "relative aspect-square rounded-lg overflow-hidden border-2 group transition-all",
                      sel ? "border-primary ring-2 ring-primary/40" : "border-border hover:border-primary/40",
                    )}
                  >
                    {it.type === "image" ? (
                      <img src={it.url} alt={it.name} loading="lazy" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-black/60 flex items-center justify-center text-white">
                        <Video size={28} />
                      </div>
                    )}
                    {sel && (
                      <div className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-1 shadow">
                        <Check size={12} />
                      </div>
                    )}
                    <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 to-transparent text-white text-[10px] px-1.5 py-1 truncate">
                      {it.name}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button onClick={confirm} disabled={pickedCount === 0}>
            Utiliser{multiple ? ` (${pickedCount})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
