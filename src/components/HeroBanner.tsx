import { useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { proxifyUrl } from "@/lib/discordProxy";

const CACHE_KEY = "site_settings_cache";
const EMPTY_SETTINGS: SiteSettings = { site_title: "", site_slogan: "", banner_url: null, banner_videos: [] };

interface SiteSettings {
  site_title: string;
  site_slogan: string;
  banner_url: string | null;
  banner_videos?: string[] | null;
  pwa_icon_url?: string | null;
  updated_at?: string | null;
}

const withCacheVersion = (url: string | null | undefined, version: string): string | null => {
  if (!url) return null;
  if (!version) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}v=${encodeURIComponent(version)}`;
};

const getCached = (): SiteSettings => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    return EMPTY_SETTINGS;
  }
  return EMPTY_SETTINGS;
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
  const [mediaVersion, setMediaVersion] = useState(cached.updated_at || "");
  const [videoIdx, setVideoIdx] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const applySettings = useCallback((s: SiteSettings) => {
    setTitle((prev) => (prev === s.site_title ? prev : s.site_title));
    setSlogan((prev) => (prev === s.site_slogan ? prev : s.site_slogan));
    setBannerUrl((prev) => (prev === s.banner_url ? prev : s.banner_url));
    setMediaVersion((prev) => (prev === (s.updated_at || "") ? prev : s.updated_at || ""));
    setVideos((prev) => {
      const next = s.banner_videos || [];
      return prev.join("|") === next.join("|") ? prev : next;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const handle = (data: any) => {
      if (!data || cancelled) return false;
      const s: SiteSettings = {
        site_title: data.site_title ?? "",
        site_slogan: data.site_slogan ?? "",
        banner_url: data.banner_url || null,
        banner_videos: Array.isArray(data.banner_videos) ? data.banner_videos : [],
        pwa_icon_url: data.pwa_icon_url || null,
        updated_at: data.updated_at || null,
      };
      applySettings(s);
      try {
        const prev = getCached();
        localStorage.setItem(CACHE_KEY, JSON.stringify({ ...prev, ...s }));
      } catch { void 0; }
      return true;
    };
    const fetchFromClient = () => {
      supabase
        .from("site_settings")
        .select("site_title,site_slogan,banner_url,banner_videos,pwa_icon_url,updated_at")
        .eq("id", 1)
        .maybeSingle()
        .then(({ data }) => handle(data));
    };
    // Toujours rafraîchir depuis le cache local en premier (cas d'un retour BFCache
    // / d'une réouverture d'iframe Discord où l'effet rejoue mais l'état pourrait
    // avoir été perdu).
    applySettings(getCached());
    // Reuse the in-flight request fired from index.html (no double round-trip)
    const inflight = (window as any).__siteSettingsPromise__;
    if (inflight && typeof inflight.then === "function") {
      inflight
        .then((data: any) => {
          // In iframed contexts (Discord Activity, Lovable preview) the inline
          // fetch can be blocked → data null. Fall back to the proxied client.
          if (!handle(data)) fetchFromClient();
        })
        .catch(() => fetchFromClient());
    } else {
      fetchFromClient();
    }

    // BFCache / iframe re-show : Discord ET Lovable mobile preview suspendent
    // puis restaurent l'iframe. Certains contextes (Discord) émettent pageshow
    // avec persisted=true, d'autres (Lovable mobile) émettent juste un
    // visibilitychange sans persisted. On force le rechargement dans les deux
    // cas pour garantir l'affichage du header / vidéo.
    const forceRefresh = () => {
      applySettings(getCached());
      fetchFromClient();
      setVideoReady(false);
      setVideoFailed(false);
      const v = videoRef.current;
      if (v) {
        try { v.load(); v.play().catch(() => {}); } catch { void 0; }
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      // Always refresh on pageshow (works for both BFCache and normal restores)
      if (e.persisted) forceRefresh();
    };
    let wasHidden = false;
    const onVisible = () => {
      if (document.visibilityState === "hidden") {
        wasHidden = true;
        return;
      }
      if (document.visibilityState === "visible" && wasHidden) {
        wasHidden = false;
        // L'iframe vient d'être réaffichée → on relance comme un BFCache restore.
        forceRefresh();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [applySettings]);

  useEffect(() => {
    const refreshFromLocalCache = () => applySettings(getCached());
    window.addEventListener("site-settings-cache-updated", refreshFromLocalCache);
    return () => window.removeEventListener("site-settings-cache-updated", refreshFromLocalCache);
  }, [applySettings]);

  // Reset index when videos change
  const videosKey = videos.join("|");
  useEffect(() => {
    setVideoIdx(0);
  }, [videosKey]);

  const hasVideo = videos.length > 0;
  const currentVideoRaw = hasVideo ? videos[videoIdx % videos.length] : null;
  // Inside Discord Activity, rewrite Supabase URLs to /.proxy/supabase so
  // CSS background-image + media fetches pass the iframe CSP.
  const currentVideo = proxifyUrl(withCacheVersion(currentVideoRaw, mediaVersion)) ?? null;
  const versionedBannerUrl = proxifyUrl(withCacheVersion(bannerUrl, mediaVersion)) ?? null;

  // Precharge la prochaine video pour transitions instantanees
  useEffect(() => {
    if (videos.length < 2) return;
    const nextRaw = videos[(videoIdx + 1) % videos.length];
    const next = withCacheVersion(nextRaw, mediaVersion);
    if (!next) return;
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "video";
    link.href = next;
    document.head.appendChild(link);
    return () => { try { document.head.removeChild(link); } catch { void 0; } };
  }, [videoIdx, videos, mediaVersion]);

  useEffect(() => {
    setVideoReady(false);
    setVideoFailed(false);
    if (!currentVideo) return;

    const video = videoRef.current;
    if (!video) return;

    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.load();

    const tryPlay = () => {
      video.play().catch(() => setVideoReady(false));
    };

    const onVisibilityChange = () => {
      if (!document.hidden) tryPlay();
    };

    const play = window.setTimeout(tryPlay, 50);
    window.addEventListener("focus", tryPlay);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearTimeout(play);
      window.removeEventListener("focus", tryPlay);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [currentVideo]);

  const handleVideoEnded = () => {
    if (videos.length > 1) {
      setVideoIdx((i) => (i + 1) % videos.length);
    } else if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    }
  };

  // Do not hot-swap the header background to a blob: URL after first paint.
  // Mobile webviews can render the direct image for a split second, then blank
  // the CSS background when useCachedMediaUrl replaces it with a blob URL.
  const bannerDisplayUrl = versionedBannerUrl ?? undefined;
  const showVideo = Boolean(currentVideo && !videoFailed);

  return (
    <div
      className="w-full py-6 px-4 flex flex-col items-center justify-center gap-1 relative isolate overflow-hidden min-h-[160px] sm:min-h-[180px] md:min-h-[220px]"
      style={bannerDisplayUrl ? { backgroundImage: `url(${bannerDisplayUrl})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      {showVideo && (
        <video
          ref={videoRef}
          key={currentVideo}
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
          poster={bannerDisplayUrl}
        >
          <source src={currentVideo} type={currentVideo ? getVideoType(currentVideo) : "video/mp4"} />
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
