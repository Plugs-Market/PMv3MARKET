import { productMediaUrl } from "@/lib/supabaseImage";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ChevronLeft, ChevronRight, Loader2, Maximize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import CachedVideo from "@/components/CachedVideo";

interface ProductVideoPlayerProps {
  videoUrls: string[];
  productName: string;
  /** Parallel array: which variant group each video is assigned to (or "" for all). */
  groupIds?: string[];
  /** Currently selected variant group, or null to show all. */
  selectedGroupId?: string | null;
}

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
};

const ProductVideoPlayer = ({ videoUrls: rawVideoUrls, productName, groupIds, selectedGroupId }: ProductVideoPlayerProps) => {
  const videoUrls = rawVideoUrls.map((u) => productMediaUrl(u));

  const { toast } = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const resumeOnLoadRef = useRef(false);

  const [currentVideoIdx, setCurrentVideoIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Auto-jump only when the user actually changes the selected variant group
  const lastGroupRef = useRef<string | null | undefined>(selectedGroupId);
  useEffect(() => {
    if (lastGroupRef.current === selectedGroupId) return;
    lastGroupRef.current = selectedGroupId;
    if (!selectedGroupId || !groupIds || groupIds.length === 0) return;
    const target = groupIds.findIndex((g) => g === selectedGroupId);
    if (target >= 0) setCurrentVideoIdx(target);
  }, [selectedGroupId, groupIds]);

  const currentVideoUrl = videoUrls[currentVideoIdx];
  const hasMultipleVideos = videoUrls.length > 1;
  const progressValue = useMemo(() => {
    if (!duration) return 0;
    return Math.min((currentTime / duration) * 100, 100);
  }, [currentTime, duration]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setIsLoading(true);
    setIsPlaying(false);
    setErrorMessage(null);
    setCurrentTime(0);
    setDuration(0);
    video.pause();
    video.currentTime = 0;
    video.load();
  }, [currentVideoUrl]);

  useEffect(() => {
    return () => { videoRef.current?.pause(); };
  }, []);

  const playVideo = async () => {
    const video = videoRef.current;
    if (!video) return;
    setErrorMessage(null);
    try { await video.play(); } catch {
      setIsPlaying(false);
      toast({ title: "Lecture impossible", description: "Touchez à nouveau le bouton play pour lancer la vidéo.", variant: "destructive" });
    }
  };

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) { await playVideo(); return; }
    video.pause();
  };

  const selectVideo = (nextIndex: number) => {
    if (nextIndex === currentVideoIdx) return;
    const video = videoRef.current;
    resumeOnLoadRef.current = Boolean(video && !video.paused && !video.ended);
    video?.pause();
    setCurrentVideoIdx(nextIndex);
  };

  const goToPreviousVideo = () => selectVideo((currentVideoIdx - 1 + videoUrls.length) % videoUrls.length);
  const goToNextVideo = () => selectVideo((currentVideoIdx + 1) % videoUrls.length);

  const handleLoadedMetadata = () => { const video = videoRef.current; if (video) setDuration(video.duration || 0); };

  const handleCanPlay = async () => {
    setIsLoading(false);
    if (!resumeOnLoadRef.current) return;
    resumeOnLoadRef.current = false;
    try { await videoRef.current?.play(); } catch { setIsPlaying(false); }
  };

  const handleSeek = (nextProgress: number) => {
    const video = videoRef.current;
    if (!video || !duration) return;
    const nextTime = (nextProgress / 100) * duration;
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
  };

  const toggleFullscreen = async () => {
    const container = containerRef.current;
    const video = videoRef.current;
    if (!container || !video) return;

    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const vid = video as HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitSupportsFullscreen?: boolean;
    };
    const cont = container as HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };

    // Already fullscreen → exit
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } catch { /* noop */ }
      try { (screen.orientation as any)?.unlock?.(); } catch { /* noop */ }
      return;
    }

    // iOS Safari: native video fullscreen
    if (vid.webkitEnterFullscreen && !document.fullscreenEnabled) {
      try { vid.webkitEnterFullscreen(); return; } catch { /* fallback */ }
    }

    try {
      if (container.requestFullscreen) await container.requestFullscreen();
      else if (cont.webkitRequestFullscreen) await cont.webkitRequestFullscreen();
      // Force landscape on mobile when video is wider than tall
      try {
        const orientation = (screen.orientation as any);
        if (orientation?.lock && video.videoWidth >= video.videoHeight) {
          await orientation.lock("landscape").catch(() => {});
        }
      } catch { /* noop */ }
    } catch { /* noop */ }
  };

  return (
    <div className="space-y-3">
      <div ref={containerRef} className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
        <div className="relative bg-black flex items-center justify-center overflow-hidden" style={{ height: "min(65vh, 500px)" }}>
          <CachedVideo
            ref={videoRef}
            src={currentVideoUrl}
            playsInline
            preload="metadata"
            className="w-full h-full object-contain"
            onClick={() => void togglePlay()}
            onLoadStart={() => setIsLoading(true)}
            onLoadedMetadata={handleLoadedMetadata}
            onCanPlay={() => void handleCanPlay()}
            onPlaying={() => { setIsPlaying(true); setIsLoading(false); setErrorMessage(null); }}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            onWaiting={() => setIsLoading(true)}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onVolumeChange={(event) => setIsMuted(event.currentTarget.muted)}
            onError={() => { setIsLoading(false); setIsPlaying(false); setErrorMessage("Impossible de charger cette vidéo."); }}
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-3">
            <span className="rounded-full border border-border bg-background/80 px-3 py-1 text-xs font-medium text-foreground backdrop-blur-xs">
              Vidéo {currentVideoIdx + 1} / {videoUrls.length}
            </span>
          </div>
          {isLoading && !errorMessage && (
            <div className="absolute inset-0 flex items-center justify-center bg-background/55 backdrop-blur-xs">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          )}
          {errorMessage ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/90 px-6 text-center">
              <AlertCircle className="h-8 w-8 text-destructive" />
              <p className="text-sm text-foreground">{errorMessage}</p>
              <Button type="button" variant="outline" onClick={() => void playVideo()}>Réessayer</Button>
            </div>
          ) : !isPlaying && !isLoading ? (
            <button type="button" onClick={() => void togglePlay()} className="absolute inset-0 flex items-center justify-center bg-background/20 transition-colors hover:bg-background/30" aria-label="Lire la vidéo">
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
                <Play className="ml-1 h-9 w-9" />
              </span>
            </button>
          ) : null}
        </div>
        <div className="space-y-3 border-t border-border bg-card p-4">
          <div className="space-y-2">
            <input type="range" min={0} max={100} step={0.1} value={progressValue} onChange={(event) => handleSeek(Number(event.target.value))} className="h-1.5 w-full cursor-pointer accent-primary" aria-label="Progression de la vidéo" />
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button type="button" variant="default" size="icon" onClick={() => void togglePlay()} aria-label={isPlaying ? "Mettre en pause" : "Lire la vidéo"}>
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <Button type="button" variant="outline" size="icon" onClick={toggleMute} aria-label={isMuted ? "Activer le son" : "Couper le son"}>
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </Button>
              <Button type="button" variant="outline" size="icon" onClick={() => void toggleFullscreen()} aria-label="Plein écran">
                <Maximize className="h-4 w-4" />
              </Button>
            </div>
            {hasMultipleVideos && (
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="icon" onClick={goToPreviousVideo} aria-label="Vidéo précédente">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <div className="flex items-center gap-1.5">
                  {videoUrls.map((_, idx) => (
                    <button key={idx} type="button" onClick={() => selectVideo(idx)} className={`h-2.5 rounded-full transition-all ${idx === currentVideoIdx ? "w-6 bg-primary" : "w-2.5 bg-muted-foreground/30"}`} aria-label={`Voir la vidéo ${idx + 1}`} />
                  ))}
                </div>
                <Button type="button" variant="outline" size="icon" onClick={goToNextVideo} aria-label="Vidéo suivante">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">Lecteur vidéo de {productName}</p>
        </div>
      </div>
    </div>
  );
};

export default ProductVideoPlayer;