import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Loader2, ImageIcon, Video, Check, Search, FolderOpen, ChevronDown } from "lucide-react";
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
  accept?: "image" | "video" | "all";
  multiple?: boolean;
  max?: number;
  onSelect: (items: MediaLibraryItem[]) => void;
}

const PAGE_SIZE = 30;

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
  /** Cache des appartenances par album : album_id -> Set("bucket::path") */
  const [albumMembers, setAlbumMembers] = useState<Record<string, Set<string>>>({});
  const [loadingAlbumMembers, setLoadingAlbumMembers] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "image" | "video">(accept === "all" ? "all" : accept);
  const [albumFilter, setAlbumFilter] = useState<string>("all");
  const [picked, setPicked] = useState<Record<string, MediaLibraryItem>>({});
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const key = (i: MediaLibraryItem) => `${i.bucket}::${i.path}`;

  // === Chargement initial : médias + albums (sans le mapping items<->albums, fetché à la demande) ===
  useEffect(() => {
    if (!open) return;
    setPicked({});
    setAlbumFilter("all");
    setSearch("");
    setFilter(accept === "all" ? "all" : accept);
    setVisibleCount(PAGE_SIZE);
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
          setAlbums(albumsRes.data.albums.map((a: any) => ({
            id: a.id, name: a.name, count: a.count || 0,
          })));
        }
      } catch {
        toast.error("Erreur réseau");
        onClose();
      } finally { setLoading(false); }
    })();
  }, [open]);

  // === Chargement à la demande des membres d'un album sélectionné ===
  useEffect(() => {
    if (!open) return;
    if (albumFilter === "all" || albumFilter === "__none__") return;
    if (albumMembers[albumFilter]) return; // déjà en cache
    const token = localStorage.getItem("plugs_market_token");
    if (!token) return;
    setLoadingAlbumMembers(true);
    (async () => {
      try {
        const r = await supabase.functions.invoke("admin-media", {
          body: { action: "list_album_items", session_token: token, album_id: albumFilter },
        });
        const list = (r.data?.items || []) as Array<{ bucket: string; path: string }>;
        const set = new Set<string>(list.map((it) => `${it.bucket}::${it.path}`));
        setAlbumMembers((prev) => ({ ...prev, [albumFilter]: set }));
      } catch {
        toast.error("Impossible de charger l'album");
      } finally { setLoadingAlbumMembers(false); }
    })();
  }, [albumFilter, open]);

  // Reset rendu progressif quand filtres changent
  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [search, filter, albumFilter]);

  const filtered = useMemo(() => {
    let arr = items;
    if (accept !== "all") arr = arr.filter((i) => i.type === accept);
    if (filter !== "all") arr = arr.filter((i) => i.type === filter);
    if (albumFilter !== "all") {
      if (albumFilter === "__none__") {
        // "Sans album" : items qui n'apparaissent dans AUCUN album connu.
        // On utilise l'union de tous les sets en cache. Si l'album n'a pas encore été ouvert,
        // l'utilisateur peut ouvrir le menu une fois — sinon on garde un fallback simple.
        const known = new Set<string>();
        Object.values(albumMembers).forEach((s) => s.forEach((k) => known.add(k)));
        arr = arr.filter((i) => !known.has(key(i)));
      } else {
        const set = albumMembers[albumFilter];
        if (!set) arr = [];
        else arr = arr.filter((i) => set.has(key(i)));
      }
    }
    const q = search.trim().toLowerCase();
    if (q) arr = arr.filter((i) => i.name.toLowerCase().includes(q) || i.path.toLowerCase().includes(q));
    return arr;
  }, [items, accept, filter, albumFilter, albumMembers, search]);

  const visible = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);

  // Infinite scroll via IntersectionObserver
  useEffect(() => {
    if (!open) return;
    const root = scrollRef.current;
    const target = sentinelRef.current;
    if (!root || !target) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((c) => (c >= filtered.length ? c : c + PAGE_SIZE));
        }
      },
      { root, rootMargin: "200px" }
    );
    obs.observe(target);
    return () => obs.disconnect();
  }, [open, filtered.length]);

  const isPicked = (i: MediaLibraryItem) => !!picked[key(i)];
  const pickedCount = Object.keys(picked).length;

  const toggle = (i: MediaLibraryItem) => {
    if (!multiple) { setPicked({ [key(i)]: i }); return; }
    const k = key(i);
    setPicked((prev) => {
      const next = { ...prev };
      if (next[k]) delete next[k];
      else {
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

  const currentAlbumLabel =
    albumFilter === "all" ? "Tous les albums"
      : albumFilter === "__none__" ? "Sans album"
      : (albums.find((a) => a.id === albumFilter)?.name || "Album");

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-3xl max-h-[85vh] flex flex-col rounded-xl">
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

            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="flex-1 sm:max-w-[260px] justify-between font-normal"
                >
                  <span className="flex items-center gap-2 truncate">
                    <FolderOpen size={14} className="shrink-0" />
                    <span className="truncate">{currentAlbumLabel}</span>
                  </span>
                  <ChevronDown size={14} className="opacity-60 shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                sideOffset={6}
                className="z-[1400] max-h-[50vh] overflow-y-auto bg-popover w-[var(--radix-dropdown-menu-trigger-width)]"
              >
                <DropdownMenuItem onSelect={() => setAlbumFilter("all")}>
                  Tous les albums
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setAlbumFilter("__none__")}>
                  Sans album
                </DropdownMenuItem>
                {albums.length === 0 && (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">Aucun album</div>
                )}
                {albums.map((a) => (
                  <DropdownMenuItem key={a.id} onSelect={() => setAlbumFilter(a.id)}>
                    {a.name} <span className="ml-auto text-xs text-muted-foreground">{a.count}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto -mx-2 px-2">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="animate-spin mr-2" size={18} /> Chargement…
            </div>
          ) : loadingAlbumMembers && filtered.length === 0 ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="animate-spin mr-2" size={18} /> Chargement de l'album…
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-16 text-sm text-muted-foreground">Aucun média.</div>
          ) : (
            <>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {visible.map((it) => {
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
                        <div className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-1 shadow-sm">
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
              <div ref={sentinelRef} className="h-10 flex items-center justify-center text-xs text-muted-foreground">
                {visibleCount < filtered.length ? (
                  <><Loader2 className="animate-spin mr-2" size={14} /> Chargement…</>
                ) : (
                  <span>{filtered.length} média{filtered.length > 1 ? "s" : ""}</span>
                )}
              </div>
            </>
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
