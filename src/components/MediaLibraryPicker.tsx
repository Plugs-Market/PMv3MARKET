import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, ImageIcon, Video, Check, Search } from "lucide-react";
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
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "image" | "video">(accept === "all" ? "all" : accept);
  const [picked, setPicked] = useState<Record<string, MediaLibraryItem>>({});

  useEffect(() => {
    if (!open) return;
    setPicked({});
    setLoading(true);
    (async () => {
      const token = localStorage.getItem("plugs_market_token");
      if (!token) { toast.error("Non authentifié"); setLoading(false); onClose(); return; }
      try {
        const { data, error } = await supabase.functions.invoke("admin-media", {
          body: { action: "list_all", session_token: token },
        });
        if (error || !data?.success) {
          toast.error(data?.error || "Bibliothèque indisponible");
          onClose();
          return;
        }
        const all: MediaLibraryItem[] = (data.items || []).map((it: any) => ({
          bucket: it.bucket, path: it.path, name: it.name, url: it.url, type: it.type,
        }));
        setItems(all);
      } catch {
        toast.error("Erreur réseau");
        onClose();
      } finally { setLoading(false); }
    })();
  }, [open]);

  const filtered = useMemo(() => {
    let arr = items;
    if (accept !== "all") arr = arr.filter((i) => i.type === accept);
    if (filter !== "all") arr = arr.filter((i) => i.type === filter);
    const q = search.trim().toLowerCase();
    if (q) arr = arr.filter((i) => i.name.toLowerCase().includes(q) || i.path.toLowerCase().includes(q));
    return arr;
  }, [items, accept, filter, search]);

  const key = (i: MediaLibraryItem) => `${i.bucket}::${i.path}`;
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

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher…" className="pl-9" />
          </div>
          {accept === "all" && (
            <Tabs value={filter} onValueChange={(v) => setFilter(v as any)}>
              <TabsList>
                <TabsTrigger value="all">Tout</TabsTrigger>
                <TabsTrigger value="image"><ImageIcon size={14} className="mr-1" />Images</TabsTrigger>
                <TabsTrigger value="video"><Video size={14} className="mr-1" />Vidéos</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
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
