import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCachedMediaUrl } from "@/hooks/useCachedMediaUrl";

const CACHE_KEY = "site_settings_cache";

interface SiteSettings {
  site_title: string;
  site_slogan: string;
  banner_url: string | null;
  banner_videos?: string[] | null;
  pwa_icon_url?: string | null;
}

const getCached = (): SiteSettings => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { site_title: "", site_slogan: "", banner_url: null, banner_videos: [] };
};

const getVideoType = (url: string): string => {
  const clean = url.split("?")[0].toLowerCase();
  if (clean.endsWith(".webm")) return "video/webm";
  return "video/mp4";
};

const HeroBanner = () => {
  const cached = getCached();
  const [title, setTitle] = useState(cached.site_title);
  const [slogan, setSlogan] = useState(cached.site_slogan);
  const [bannerUrl, setBannerUrl] = useState<string | null>(cached.banner_url);
  const [videos, setVideos] = useState<string[]>(Array.isArray(cached.banner_videos) ? cached.banner_videos : []);
  const [videoIdx, setVideoIdx] = useState(0);
  const [playableVideoSrc, setPlayableVideoSrc] = useState<string | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);


  useEffect(() => {
    supabase.functions.invoke("admin-website", { body: { action: "get_settings" } }).then(({ data }) => {
      if (data?.success && data.settings) {
        const s: SiteSettings = {
          site_title: data.settings.site_title ?? "",
          site_slogan: data.settings.site_slogan ?? "",
          banner_url: data.settings.banner_url || null,
          banner_videos: Array.isArray(data.settings.banner_videos) ? data.settings.banner_videos : [],
          pwa_icon_url: data.settings.pwa_icon_url || null,
        };
        // Priorite cache local : on ne met a jour le state que si la valeur a reellement change
        // (evite tout flash visuel quand le cache est deja a jour)
        setTitle((prev) => (prev === s.site_title ? prev : s.site_title));
        setSlogan((prev) => (prev === s.site_slogan ? prev : s.site_slogan));
        setBannerUrl((prev) => (prev === s.banner_url ? prev : s.banner_url));
        setVideos((prev) => {
          const next = s.banner_videos || [];
          return prev.join("|") === next.join("|") ? prev : next;
        });
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(s)); } catch {}
      }
    });
  }, []);

  // Reset index when videos change
  useEffect(() => {
    setVideoIdx(0);
  }, [videos.join("|")]);

  const hasVideo = videos.length > 0;
  const currentVideo = hasVideo ? videos[videoIdx % videos.length] : null;

  useEffect(() => {
    setVideoReady(false);
    setVideoFailed(false);
    setPlayableVideoSrc(null);

    if (!currentVideo) return;

    let cancelled = false;
    let objectUrl: string | null = null;

    fetch(currentVideo, { mode: "cors", credentials: "omit" })
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error("Video load failed"))))
      .then((buffer) => {
        if (cancelled) return;
        const blob = new Blob([buffer], { type: getVideoType(currentVideo) });
        objectUrl = URL.createObjectURL(blob);
        setPlayableVideoSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setVideoFailed(true);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [currentVideo]);

  useEffect(() => {
    if (!playableVideoSrc) return;

    const video = videoRef.current;
    if (!video) return;

    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.load();

    const play = window.setTimeout(() => {
      video.play().catch(() => {
        setVideoReady(false);
      });
    }, 0);

    return () => window.clearTimeout(play);
  }, [playableVideoSrc]);

  const handleVideoEnded = () => {
    if (videos.length > 1) {
      setVideoIdx((i) => (i + 1) % videos.length);
    } else if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    }
  };

  const cachedBannerUrl = useCachedMediaUrl(bannerUrl);
  const showVideo = Boolean(playableVideoSrc && !videoFailed);

  return (
    <div
      className="w-full py-6 px-4 flex flex-col items-center justify-center gap-1 relative overflow-hidden min-h-[140px] sm:min-h-[160px] md:min-h-[180px]"
      style={cachedBannerUrl ? { backgroundImage: `url(${cachedBannerUrl})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      {showVideo && (
        <video
          ref={videoRef}
          key={playableVideoSrc}
          autoPlay
          muted
          playsInline
          preload="auto"
          loop={videos.length === 1}
          onLoadedData={() => setVideoReady(true)}
          onCanPlay={() => setVideoReady(true)}
          onPlaying={() => setVideoReady(true)}
          onError={() => setVideoFailed(true)}
          onEnded={handleVideoEnded}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${videoReady ? "opacity-100" : "opacity-0"}`}
          poster={cachedBannerUrl || undefined}
        >
          {playableVideoSrc && <source src={playableVideoSrc} type={currentVideo ? getVideoType(currentVideo) : "video/mp4"} />}
        </video>
      )}
      {hasVideo && <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/50 to-background" />}
      {!hasVideo && bannerUrl && <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/50 to-background" />}
      {!hasVideo && !bannerUrl && <div className="absolute inset-0 bg-gradient-to-b from-secondary to-background" />}
      {title && (
        <h1
          className="font-display text-2xl sm:text-3xl md:text-4xl font-black tracking-wider neon-text relative z-10"
          style={{
            filter: "drop-shadow(0 0 12px hsl(265 90% 55% / 0.7)) drop-shadow(0 2px 6px rgba(0,0,0,0.6))",
            WebkitTextStroke: "0.5px hsl(265 90% 70% / 0.3)",
          }}
        >
          {title}
        </h1>
      )}
      {slogan && (
        <p
          className="text-muted-foreground text-[10px] sm:text-xs tracking-widest uppercase relative z-10"
          style={{ textShadow: "0 1px 8px rgba(0,0,0,0.7)" }}
        >
          {slogan}
        </p>
      )}
    </div>
  );
};

export default HeroBanner;
