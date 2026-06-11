import { useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { proxifyUrl } from "@/lib/discordProxy";

const CACHE_KEY = "site_settings_cache";
const EMPTY_SETTINGS: SiteSettings = { site_title: "", site_slogan: "", banner_url: null, banner_videos: [] };
const CROSSFADE_DURATION = 1200;
// Start crossfading this many seconds before the current clip ends so the
// transition completes smoothly without ever showing the abrupt loop cut.
const CROSSFADE_LEAD_TIME = 1.3;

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

  // Double-buffer crossfade system — two video layers overlaid;
  // the hidden one preloads the next clip so we can crossfade
  // instead of remounting a single <video> (which causes a flash).
  const [bufferVideos, setBufferVideos] = useState<[number, number]>([0, -1]);
  const [visibleBuffer, setVisibleBuffer] = useState(0);
  const [bufferReady, setBufferReady] = useState([false, false]);
  const bufferRefs = useRef<(HTMLVideoElement | null)[]>([null, null]);
  const [videoFailed, setVideoFailed] = useState(false);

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
    applySettings(getCached());
    const inflight = (window as any).__siteSettingsPromise__;
    if (inflight && typeof inflight.then === "function") {
      inflight
        .then((data: any) => {
          if (!handle(data)) fetchFromClient();
        })
        .catch(() => fetchFromClient());
    } else {
      fetchFromClient();
    }

    const forceRefresh = () => {
      applySettings(getCached());
      fetchFromClient();
      setBufferReady([false, false]);
      setVideoFailed(false);
      bufferRefs.current.forEach((v) => {
        if (v) { try { v.load(); v.play().catch(() => {}); } catch { void 0; } }
      });
    };
    const onPageShow = (e: PageTransitionEvent) => {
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

  // Reset buffers when videos change
  const videosKey = videos.join("|");
  useEffect(() => {
    if (videos.length > 0) {
      // Always prime BOTH buffers — even with a single video we use the
      // second buffer to crossfade into a fresh playback (no native loop cut)
      setBufferVideos(videos.length > 1 ? [0, 1] : [0, 0]);
      setVisibleBuffer(0);
      setBufferReady([false, false]);
      setVideoFailed(false);
    } else {
      setBufferVideos([0, -1]);
      setVisibleBuffer(0);
      setBufferReady([false, false]);
    }
  }, [videosKey]);

  const hasVideo = videos.length > 0;

  const getBufferUrl = (bufIdx: number) => {
    const videoIdx = bufferVideos[bufIdx];
    if (videoIdx < 0 || !videos[videoIdx]) return null;
    return proxifyUrl(withCacheVersion(videos[videoIdx], mediaVersion)) ?? null;
  };

  const versionedBannerUrl = proxifyUrl(withCacheVersion(bannerUrl, mediaVersion)) ?? null;
  const bannerDisplayUrl = versionedBannerUrl ?? undefined;

  const handleBufferReady = (bufIdx: number) => {
    setBufferReady((prev) => {
      if (prev[bufIdx]) return prev;
      const next = [...prev];
      next[bufIdx] = true;
      return next;
    });
    // Only autoplay the visible buffer here; the hidden one starts right
    // before the crossfade so it's already playing when it becomes visible.
    if (bufIdx === visibleBuffer) {
      bufferRefs.current[bufIdx]?.play().catch(() => {});
    }
  };

  // Ref guard so we trigger the crossfade swap only once per cycle
  const swapArmedRef = useRef(false);

  const handleTimeUpdate = (bufIdx: number) => {
    if (bufIdx !== visibleBuffer || swapArmedRef.current) return;
    const video = bufferRefs.current[bufIdx];
    if (!video || !video.duration || !isFinite(video.duration)) return;
    const remaining = video.duration - video.currentTime;
    if (remaining > CROSSFADE_LEAD_TIME) return;

    const hiddenBuf = 1 - bufIdx;
    const hiddenEl = bufferRefs.current[hiddenBuf];
    if (!hiddenEl) return;

    const currentVideoIdx = bufferVideos[bufIdx];
    const nextVideoIdx = videos.length > 1
      ? (currentVideoIdx + 1) % videos.length
      : currentVideoIdx; // same clip — restart it on the hidden buffer

    swapArmedRef.current = true;

    const startCrossfade = () => {
      try { hiddenEl.currentTime = 0; } catch { void 0; }
      hiddenEl.play().catch(() => {});
      setVisibleBuffer(hiddenBuf);
    };

    // If hidden buffer already holds the right clip and is ready, swap now.
    if (bufferVideos[hiddenBuf] === nextVideoIdx && bufferReady[hiddenBuf]) {
      startCrossfade();
    } else {
      // Otherwise point hidden buffer to the right clip; the readiness effect
      // below will perform the crossfade as soon as it can play.
      setBufferVideos((prev) => {
        const next = [...prev] as [number, number];
        next[hiddenBuf] = nextVideoIdx;
        return next;
      });
      setBufferReady((prev) => {
        if (!prev[hiddenBuf]) return prev;
        const next = [...prev];
        next[hiddenBuf] = false;
        return next;
      });
    }
  };

  // Swap to hidden buffer when armed and ready — crossfade via CSS opacity
  useEffect(() => {
    if (!swapArmedRef.current) return;
    const hiddenBuf = 1 - visibleBuffer;
    if (bufferReady[hiddenBuf] && bufferVideos[hiddenBuf] >= 0) {
      const hiddenEl = bufferRefs.current[hiddenBuf];
      if (hiddenEl) {
        try { hiddenEl.currentTime = 0; } catch { void 0; }
        hiddenEl.play().catch(() => {});
      }
      const oldVisible = visibleBuffer;
      setVisibleBuffer(hiddenBuf);

      const timer = setTimeout(() => {
        const oldVideo = bufferRefs.current[oldVisible];
        if (oldVideo) {
          oldVideo.pause();
          try { oldVideo.currentTime = 0; } catch { void 0; }
        }
        setBufferReady((prev) => {
          const next = [...prev];
          next[oldVisible] = false;
          return next;
        });
        swapArmedRef.current = false;
      }, CROSSFADE_DURATION);
      return () => clearTimeout(timer);
    }
  }, [bufferReady, visibleBuffer, bufferVideos]);

  const showVideo = Boolean(getBufferUrl(visibleBuffer) && !videoFailed);

  return (
    <div
      className="w-full py-6 px-4 flex flex-col items-center justify-center gap-1 relative isolate overflow-hidden min-h-[160px] sm:min-h-[180px] md:min-h-[220px]"
      style={bannerDisplayUrl ? { backgroundImage: `url(${bannerDisplayUrl})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      {showVideo && [0, 1].map((bufIdx) => {
        const url = getBufferUrl(bufIdx);
        if (!url) return null;
        const isVisible = bufIdx === visibleBuffer;
        return (
          <video
            key={`hero-vid-${bufIdx}`}
            ref={(el) => { bufferRefs.current[bufIdx] = el; }}
            src={url}
            muted
            playsInline
            preload="auto"
            loop={videos.length === 1}
            onEnded={() => handleBufferEnded(bufIdx)}
            onCanPlay={() => handleBufferReady(bufIdx)}
            onLoadedData={() => handleBufferReady(bufIdx)}
            onError={() => { if (isVisible) setVideoFailed(true); }}
            className={`absolute inset-0 w-full h-full object-cover transition-opacity ease-in-out ${isVisible && bufferReady[bufIdx] ? "opacity-100" : "opacity-0"}`}
            style={{ transitionDuration: `${CROSSFADE_DURATION}ms` }}
            poster={bannerDisplayUrl}
          />
        );
      })}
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
