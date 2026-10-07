import { ComponentType, useCallback, useEffect, useMemo, useState } from "react";
import type { LucideProps } from "lucide-react";

import { ArrowLeft, LayoutTemplate, ImageIcon, Video, Database, HardDrive, Loader2, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  clearMediaCacheWithProgress,
  formatBytes,
  getLocalStorageBytes,
  getMediaCacheStats,
  getMediaQuota,
  getStorageEstimate,
  type MediaCacheStats,
} from "@/lib/mediaCache";
import { getCacheMode, isTelegramMiniApp, type CacheMode } from "@/lib/telegramCacheMode";

import { purgeServiceWorkerMedia } from "@/lib/media-sw";
import { useAuth } from "@/hooks/useAuth";
import { useQueryClient } from "@tanstack/react-query";


/** Taille du cache des pages de l'app (mise en forme, styles, polices) gardé par le téléphone. */
async function getPageCacheBytes(): Promise<number> {
  try {
    if (typeof caches === "undefined") return 0;
    const names = (await caches.keys()).filter((n) => n.startsWith("pm-assets"));
    let total = 0;
    for (const name of names) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        const res = await cache.match(req);
        if (!res) continue;
        const len = Number(res.headers.get("content-length") || 0);
        total += len > 0 ? len : (await res.blob()).size;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

interface StoragePageProps {
  onBack: () => void;
}

type Segment = {
  key: string;
  label: string;
  bytes: number;
  color: string;
  Icon: ComponentType<LucideProps>;
};


const StoragePage = ({ onBack }: StoragePageProps) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [stats, setStats] = useState<MediaCacheStats | null>(null);
  const [cacheMode, setCacheMode] = useState<CacheMode | null>(null);
  const [inTelegram, setInTelegram] = useState(false);
  useEffect(() => {
    setInTelegram(isTelegramMiniApp());
    void getCacheMode().then(setCacheMode);
  }, []);
  const [localBytes, setLocalBytes] = useState(0);
  const [pageBytes, setPageBytes] = useState(0);
  const [estimate, setEstimate] = useState<{ usage: number; quota: number }>({ usage: 0, quota: 0 });
  const [mediaLimit, setMediaLimit] = useState(0);
  const [loading, setLoading] = useState(true);

  const [clearing, setClearing] = useState(false);
  const [progress, setProgress] = useState(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    const [s, e, q, p] = await Promise.all([getMediaCacheStats(), getStorageEstimate(), getMediaQuota(), getPageCacheBytes()]);
    setPageBytes(p);
    setStats(s);
    setEstimate(e);
    setMediaLimit(q);
    setLocalBytes(getLocalStorageBytes());
    setLoading(false);
  }, []);


  useEffect(() => {
    void refresh();
  }, [refresh]);

  const segments: Segment[] = useMemo(() => {
    const s = stats;
    return [
      { key: "images", label: "Photos", bytes: s?.byCategory.images.bytes || 0, color: "hsl(195 90% 60%)", Icon: ImageIcon },
      { key: "products", label: "Photos et vidéos produits", bytes: s?.byCategory.products?.bytes || 0, color: "hsl(170 80% 50%)", Icon: ImageIcon },
      { key: "banner", label: "Bannière d'accueil", bytes: s?.byCategory.banner?.bytes || 0, color: "hsl(10 90% 62%)", Icon: Video },
      { key: "icons", label: "Icônes de catégories", bytes: s?.byCategory.categoryIcons?.bytes || 0, color: "hsl(55 90% 58%)", Icon: ImageIcon },
      { key: "videos", label: "Vidéos", bytes: s?.byCategory.videos.bytes || 0, color: "hsl(265 85% 65%)", Icon: Video },
      { key: "other", label: "Autres médias", bytes: s?.byCategory.other.bytes || 0, color: "hsl(35 95% 60%)", Icon: Sparkles },
      { key: "pages", label: "Pages de l'app", bytes: pageBytes, color: "hsl(320 80% 62%)", Icon: LayoutTemplate },
      { key: "local", label: "Préférences locales", bytes: localBytes, color: "hsl(150 70% 55%)", Icon: Database },
    ];
  }, [stats, localBytes, pageBytes]);

  const total = segments.reduce((a, b) => a + b.bytes, 0);
  const quotaUsedPct = estimate.quota > 0 ? Math.min(100, (estimate.usage / estimate.quota) * 100) : 0;

  const handleClear = async () => {
    setClearing(true);
    setProgress(0);
    try {
      await clearMediaCacheWithProgress((r) => setProgress(Math.round(r * 100)));
      await purgeServiceWorkerMedia();
      // Données gardées en mémoire pour cet utilisateur : rechargées fraîches depuis le serveur.
      queryClient.removeQueries();

      // small pause so the user sees 100%
      await new Promise((r) => setTimeout(r, 350));
      await refresh();
    } finally {
      setClearing(false);
      setProgress(0);
    }
  };

  // Donut math
  const R = 70;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const donutSegs = segments
    .filter((s) => s.bytes > 0)
    .map((s) => {
      const frac = total > 0 ? s.bytes / total : 0;
      const dash = `${frac * C} ${C}`;
      const seg = { ...s, dash, dashOffset: -offset, frac };
      offset += frac * C;
      return seg;
    });

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <h2 className="font-display text-2xl font-bold neon-text">Données et stockage</h2>
      </div>

      {cacheMode && (
        <div className="mb-4 p-3 rounded-xl bg-card card-neon-border text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">
            {cacheMode === "sw" ? "Cache appareil complet" : inTelegram ? "Cache du navigateur Telegram" : "Cache du navigateur"}
          </span>
          {cacheMode === "http-only" && (
            <p className="mt-1">
              Sur cet appareil, les photos et vidéos déjà vues sont gardées par le navigateur et ne sont pas retéléchargées, mais leur taille ne peut pas être affichée ici.
            </p>
          )}
        </div>
      )}

      {/* Donut chart */}
      <div className="flex flex-col items-center gap-4 p-6 rounded-2xl bg-card card-neon-border mb-6">
        <div className="relative h-48 w-48">
          <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90">
            <circle cx="90" cy="90" r={R} fill="none" stroke="hsl(var(--muted))" strokeOpacity={0.25} strokeWidth="18" />
            {total > 0 &&
              donutSegs.map((s) => (
                <circle
                  key={s.key}
                  cx="90"
                  cy="90"
                  r={R}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="18"
                  strokeDasharray={s.dash}
                  strokeDashoffset={s.dashOffset}
                  strokeLinecap="butt"
                />
              ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            {loading ? (
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            ) : (
              <>
                <p className="font-display text-2xl font-bold neon-text">{formatBytes(total)}</p>
                <p className="text-[11px] text-muted-foreground mt-1">utilisés</p>
              </>
            )}
          </div>
        </div>

        <div className="text-center">
          <h3 className="font-semibold text-foreground">Utilisation du stockage</h3>
          <p className="text-xs text-muted-foreground mt-1">
            {estimate.quota > 0
              ? `L'app utilise ${formatBytes(estimate.usage)} sur ${formatBytes(estimate.quota)} disponibles.`
              : "Cache local, accélère le chargement de l'app."}
          </p>
          {estimate.quota > 0 && (
            <div className="mt-3 h-1.5 w-48 rounded-full bg-muted/40 overflow-hidden">
              <div
                className="h-full bg-primary"
                style={{ width: `${quotaUsedPct}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {!user && (
        <div className="mb-4 p-4 rounded-xl bg-card/60 border border-border/40 text-xs text-muted-foreground leading-relaxed">
          <p className="text-foreground font-medium mb-1">Vous n'êtes pas connecté</p>
          L'enregistrement des photos et vidéos démarre à votre première connexion sur cet appareil.
          Une fois activé, il reste actif même après une déconnexion.
        </div>
      )}


      {/* Breakdown */}
      <div className="rounded-2xl bg-card card-neon-border divide-y divide-border/50 mb-4 overflow-hidden">
        {segments.map(({ key, label, bytes, color, Icon }) => {
          const pct = total > 0 ? (bytes / total) * 100 : 0;
          return (
            <div key={key} className="flex items-center gap-3 p-4">
              <div
                className="h-9 w-9 rounded-full flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${color}33`, color }}
              >
                <Icon size={18} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <p className="text-foreground font-medium">{label}</p>
                  <span className="text-xs text-muted-foreground">{pct.toFixed(1)}%</span>
                </div>
              </div>
              <p className="text-sm text-muted-foreground tabular-nums shrink-0">{formatBytes(bytes)}</p>
            </div>
          );
        })}
      </div>

      {/* Clear button */}
      <Button
        onClick={handleClear}
        disabled={clearing || loading || total === 0}
        className="w-full h-12 rounded-full font-semibold"
      >
        <Trash2 size={16} className="mr-2" />
        Vider le cache média {total > 0 ? formatBytes((stats?.totalBytes || 0) + pageBytes) : ""}
      </Button>

      <p className="text-[11px] text-center text-muted-foreground mt-3 leading-relaxed px-4">
        Les médias et les pages de l'app resteront disponibles dans le cloud et seront retéléchargés à la demande.
        Vos préférences locales (connexion, panier) ne sont pas affectées.
      </p>

      {/* Storage stats info */}
      <div className="mt-6 p-4 rounded-xl bg-card/60 border border-border/40 flex items-start gap-3">
        <HardDrive className="text-primary shrink-0 mt-0.5" size={18} />
        <div className="text-xs text-muted-foreground leading-relaxed">
          <p className="text-foreground font-medium mb-1">Comment ça marche ?</p>
          Les photos et vidéos consultées sont enregistrées sur cet appareil
          {mediaLimit > 0 ? `, dans la limite de ${formatBytes(mediaLimit)} calculée selon l'espace disponible` : ""},
          pour réduire votre consommation de données. Un fichier déjà enregistré n'est jamais
          retéléchargé. Le cache appartient à l'appareil : il n'est pas vidé quand vous changez de
          compte, seul le bouton ci-dessus le supprime.

        </div>
      </div>

      {/* Progress dialog */}
      <Dialog open={clearing} onOpenChange={() => { /* lock */ }}>
        <DialogContent className="bg-card border-primary/20 max-w-sm" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="sr-only">Nettoyage du cache</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center justify-center py-8">
            <div className="relative h-20 w-20 mb-4">
              <Loader2 className="h-20 w-20 animate-spin text-primary/40" />
              <Trash2 className="absolute inset-0 m-auto h-7 w-7 text-primary" />
            </div>
            <p className="font-display text-2xl font-bold neon-text mb-2">{progress}%</p>
            <p className="text-xs text-muted-foreground text-center max-w-[240px]">
              Veuillez garder cette fenêtre ouverte pendant que l'application vide votre cache.
            </p>
            <div className="mt-5 h-1.5 w-full rounded-full bg-muted/30 overflow-hidden">
              <div
                className="h-full bg-primary transition-[width] duration-200 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default StoragePage;
