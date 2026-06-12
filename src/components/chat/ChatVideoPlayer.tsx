import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import CachedVideo from "@/components/CachedVideo";

interface Props {
  src: string;
  poster?: string | null;
}

let activeVideo: HTMLVideoElement | null = null;

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * Chat video player:
 *  - Shows a first-frame poster instead of a black preview.
 *  - Custom play overlay button so tapping it reliably starts playback
 *    (some mobile browsers ignore taps that land between native controls).
 *  - Native <video controls> appear only once playback has started.
 *  - Never calls stopPropagation, so the bubble's long-press menu still works.
 */
const ChatVideoPlayer = ({ src, poster: posterProp }: Props) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [previewReady, setPreviewReady] = useState(Boolean(posterProp));
  const poster = useMemo(() => posterProp || undefined, [posterProp]);

  useEffect(() => {
    // Reset when the URL changes (e.g. optimistic blob -> real URL).
    setStarted(false);
    setPlaying(false);
    setLoading(false);
    setCurrentTime(0);
    setDuration(0);
    setPreviewReady(Boolean(posterProp));
  }, [src, posterProp]);

  useEffect(() => () => {
    const v = videoRef.current;
    if (v) v.pause();
    if (activeVideo === v) activeVideo = null;
  }, []);

  const play = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (activeVideo && activeVideo !== v) activeVideo.pause();
      activeVideo = v;
      setLoading(true);
      if (!started && v.currentTime > 0.25) {
        v.currentTime = 0;
        setCurrentTime(0);
      }
      await v.play();
      setStarted(true);
      setPlaying(true);
      setLoading(false);
    } catch {
      // Most likely autoplay/gesture issue — keep overlay visible so the user
      // can tap again. Some iOS versions need a second tap.
      setLoading(false);
      setStarted(false);
    }
  };

  const togglePlay = async () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) await play();
    else v.pause();
  };

  const seek = (value: number) => {
    const v = videoRef.current;
    if (!v || !duration) return;
    const next = (value / 100) * duration;
    v.currentTime = next;
    setCurrentTime(next);
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const openFullscreen = async () => {
    const v = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    const c = containerRef.current;
    if (!v || !c) return;
    try {
      if (v.webkitEnterFullscreen) { v.webkitEnterFullscreen(); return; }
      if (c.requestFullscreen) await c.requestFullscreen();
    } catch { /* ignore */ }
  };

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const preparePreviewFrame = (video: HTMLVideoElement) => {
    const d = video.duration || 0;
    setDuration(d);
    if (started || !Number.isFinite(d) || d <= 0.4) return;
    try {
      // La miniature demandée est la 10e image, pas la 10e seconde.
      // Les navigateurs n'exposent pas le FPS exact : 10/30 ≈ 0,33s est le meilleur repère léger côté client.
      const target = Math.min(10 / 30, Math.max(0.05, d - 0.05));
      if (Math.abs(video.currentTime - target) > 0.04) video.currentTime = target;
    } catch { /* ignore */ }
  };

  return (
    <div
      ref={containerRef}
      className="relative inline-block w-[min(72vw,260px)] max-w-full overflow-hidden rounded-lg bg-card/70 shadow-sm ring-1 ring-border/40"
    >
      <CachedVideo
        ref={videoRef}
        src={src}
        poster={poster}
        playsInline
        preload="auto"
        className="block h-auto max-h-60 w-full rounded-lg bg-card object-cover transition-opacity duration-200 opacity-100"
        onClick={() => void togglePlay()}
        onLoadedMetadata={(e) => preparePreviewFrame(e.currentTarget)}
        onSeeked={(e) => { if (!started && e.currentTarget.currentTime > 0) setPreviewReady(true); }}
        onLoadedData={(e) => { if (!started && e.currentTarget.currentTime > 0) setPreviewReady(true); }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onWaiting={() => setLoading(true)}
        onCanPlay={() => setLoading(false)}
        onPlay={() => { setStarted(true); setPlaying(true); setLoading(false); }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
      />
      {(!started || loading) && (
        <button
          type="button"
          aria-label="Lire la vidéo"
          onClick={(e) => { e.stopPropagation(); void play(); }}
          className="absolute inset-0 flex items-center justify-center bg-background/10 transition-colors hover:bg-background/20"
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/95 text-primary-foreground shadow-lg shadow-primary/30">
            {loading ? <span className="h-6 w-6 animate-spin rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground" /> : <Play className="ml-0.5 h-6 w-6" />}
          </span>
        </button>
      )}
      {started && (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-background/90 via-background/55 to-transparent px-2 pb-1.5 pt-6">
          <input
            type="range"
            min={0}
            max={100}
            step={0.1}
            value={progress}
            onChange={(e) => seek(Number(e.target.value))}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className="block h-1 w-full cursor-pointer accent-primary"
            aria-label="Progression vidéo"
          />
          <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-foreground">
            <button type="button" onClick={(e) => { e.stopPropagation(); void togglePlay(); }} className="flex h-7 w-7 items-center justify-center rounded-full bg-background/70 text-foreground backdrop-blur">
              {playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
            </button>
            <span className="min-w-0 flex-1 tabular-nums text-muted-foreground">{formatTime(currentTime)} / {formatTime(duration)}</span>
            <button type="button" onClick={(e) => { e.stopPropagation(); toggleMute(); }} className="flex h-7 w-7 items-center justify-center rounded-full bg-background/70 text-foreground backdrop-blur">
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <button type="button" onClick={(e) => { e.stopPropagation(); void openFullscreen(); }} className="flex h-7 w-7 items-center justify-center rounded-full bg-background/70 text-foreground backdrop-blur">
              <Maximize size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChatVideoPlayer;
