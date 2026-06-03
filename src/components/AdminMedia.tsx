import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Image as ImageIcon, Video as VideoIcon, Loader2, RefreshCw, Trash2, FolderOpen, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"image" | "video">("image");
  const [bucketFilter, setBucketFilter] = useState<string>("__all__");
  const [lightbox, setLightbox] = useState<{ list: string[]; index: number } | null>(null);

  const token = () => localStorage.getItem("plugs_market_token") || "";

  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-media", {
        body: { action: "list_all", session_token: token() },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      setItems(data.items || []);
    } catch (e: any) {
      toast.error(e.message || "Erreur de chargement");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const buckets = useMemo(() => Array.from(new Set(items.map((i) => i.bucket))).sort(), [items]);
  const filtered = useMemo(
    () => items.filter((i) => i.type === tab && (bucketFilter === "__all__" || i.bucket === bucketFilter)),
    [items, tab, bucketFilter]
  );

  const openAt = (index: number) => {
    setLightbox({ list: filtered.map((i) => i.url), index });
  };

  const handleDownload = async (item: MediaItem, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await fetch(item.url, { mode: "cors", cache: "no-store" });
      if (!res.ok) throw new Error("Téléchargement impossible");
      const blob = await res.blob();
      const mime = blob.type || (item.type === "image" ? "image/jpeg" : "video/mp4");
      const file = new File([blob], item.name, { type: mime });

      // iOS / Android: use Web Share so l'utilisateur peut "Enregistrer dans Photos / Pellicule"
      const nav: any = navigator;
      if (nav.canShare && nav.canShare({ files: [file] })) {
        try {
          await nav.share({ files: [file], title: item.name });
          toast.success("Partagé — choisissez « Enregistrer l'image/vidéo »");
          return;
        } catch (err: any) {
          if (err?.name === "AbortError") return; // user cancelled
          // fallback below
        }
      }

      // Desktop fallback: téléchargement classique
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
      // Dernier recours : ouvrir l'URL dans un nouvel onglet
      window.open(item.url, "_blank", "noopener");
      toast.error(err?.message || "Utilisez « Enregistrer » depuis l'aperçu");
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

      <Tabs value={tab} onValueChange={(v) => setTab(v as "image" | "video")}>
        <TabsList className="grid grid-cols-2 w-full mb-4">
          <TabsTrigger value="image" className="gap-2">
            <ImageIcon size={16} /> Photos ({items.filter((i) => i.type === "image").length})
          </TabsTrigger>
          <TabsTrigger value="video" className="gap-2">
            <VideoIcon size={16} /> Vidéos ({items.filter((i) => i.type === "video").length})
          </TabsTrigger>
        </TabsList>

        {buckets.length > 1 && (
          <div className="flex flex-wrap gap-2 mb-4">
            <button
              onClick={() => setBucketFilter("__all__")}
              className={`text-xs px-3 py-1 rounded-full border transition ${
                bucketFilter === "__all__"
                  ? "bg-primary/20 border-primary text-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              Tous
            </button>
            {buckets.map((b) => (
              <button
                key={b}
                onClick={() => setBucketFilter(b)}
                className={`text-xs px-3 py-1 rounded-full border transition ${
                  bucketFilter === b
                    ? "bg-primary/20 border-primary text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {b}
              </button>
            ))}
          </div>
        )}

        <TabsContent value={tab} className="mt-0">
          {loading ? (
            <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
          ) : filtered.length === 0 ? (
            <p className="text-center text-muted-foreground py-12">Aucun média</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filtered.map((item, idx) => (
                <button
                  key={`${item.bucket}/${item.path}`}
                  onClick={() => openAt(idx)}
                  className="group relative aspect-square rounded-xl overflow-hidden border border-border bg-card/40 hover:border-primary/60 transition"
                >
                  {item.type === "image" ? (
                    <img
                      src={item.url}
                      alt={item.name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <>
                      <video
                        src={item.url}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover bg-black"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 pointer-events-none">
                        <VideoIcon className="text-white drop-shadow-lg" size={28} />
                      </div>
                    </>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 text-left">
                    <p className="text-[10px] text-white/90 truncate">{item.bucket}</p>
                    <p className="text-[10px] text-white/60">{formatSize(item.size)}</p>
                  </div>
                  <div className="absolute top-1.5 right-1.5 flex gap-1 transition">
                    <span
                      onClick={(e) => handleDownload(item, e)}
                      title="Enregistrer dans la pellicule"
                      className="p-1.5 rounded-full bg-primary/80 text-primary-foreground cursor-pointer hover:bg-primary"
                    >
                      <Download size={12} />
                    </span>
                    {!isDemoAdmin && (
                      <span
                        onClick={(e) => handleDelete(item, e)}
                        title="Supprimer définitivement du cloud"
                        className="p-1.5 rounded-full bg-destructive/80 text-destructive-foreground cursor-pointer hover:bg-destructive"
                      >
                        <Trash2 size={12} />
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {lightbox && (
        <ImageLightbox
          images={lightbox.list}
          initialIndex={lightbox.index}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
};

export default AdminMedia;
