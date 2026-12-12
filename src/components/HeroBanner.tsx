import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { bannerSettingsQuery, SITE_SETTINGS_QUERY_KEY } from "@/lib/publicQueries";
import { proxifyUrl } from "@/lib/discordProxy";
import { getCachedUrlFromDisk, peekCachedUrl, warmCacheAfterNativeLoad, discardCachedObjectUrl } from "@/lib/mediaCache";
import { useCachedMediaUrl } from "@/hooks/useCachedMediaUrl";
import { optimizedStorageUrl } from "@/lib/supabaseImage";
import { isForeignSiteMedia } from "@/lib/site/foreign-media";

const CACHE_KEY = "site_settings_cache";
const EMPTY_SETTINGS: SiteSettings = {
  site_title: "",
  site_slogan: "",
  banner_url: null,
  banner_videos: [],
};
const LEGACY_BANNER_MARKERS = [
  "/defaults/hero-banner",
];
const CROSSFADE_DURATION = 1200;
const CROSSFADE_LEAD_TIME = 1.3;

interface SiteSettings {
  site_title: string;
  site_slogan: string;
  banner_url: string | null;
  banner_videos?: string[] | null;
  pwa_icon_url?: string | null;
  updated_at?: string | null;
}

/** Marqueur de version propre au fichier : change seulement quand l'admin remplace le média. */
const fileMarker = (url: string): string => {
  let h = 2166136261;
  for (let i = 0; i < url.length; i++) h = Math.imul(h ^ url.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};
const withCacheVersion = (url: string | null | undefined, _version?: string): string | null => {
  if (!url) return null;
  const clean = url.split("?")[0];
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}pmban=${fileMarker(clean)}`;
};

const isLegacyBannerUrl = (url: string | null | undefined): boolean => {
  if (!url) return false;
  if (LEGACY_BANNER_MARKERS.some((marker) => url.includes(marker))) return true;
  // Bannière héritée d'un autre projet (remix synchronisé) : jamais affichée.
  return isForeignSiteMedia(url);
};

const normalizeSettings = (s: Partial<SiteSettings> | null | undefined): SiteSettings => {
  if (!s) return EMPTY_SETTINGS;
  return {
    site_title: s.site_title ?? "",
    site_slogan: s.site_slogan ?? "",
    banner_url: isLegacyBannerUrl(s.banner_url) ? null : s.banner_url || null,
    banner_videos: Array.isArray(s.banner_videos)
      ? s.banner_videos.filter((url): url is string => Boolean(url) && !isLegacyBannerUrl(url))
      : [],
    pwa_icon_url: s.pwa_icon_url || null,
    updated_at: s.updated_at || null,
  };
};

const getCached = (): SiteSettings => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return normalizeSettings(JSON.parse(raw));
  } catch {
    return EMPTY_SETTINGS;
  }
  return EMPTY_SETTINGS;
};

const HeroBanner = () => {
  const [title, setTitle] = useState(EMPTY_SETTINGS.site_title);
  const [slogan, setSlogan] = useState(EMPTY_SETTINGS.site_slogan);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [videos, setVideos] = useState<string[]>([]);
  const [mediaVersion, setMediaVersion] = useState("");

  // Le cache local est appliqué après hydratation pour éviter tout écart SSR/client.
  useEffect(() => {
    const cached = getCached();
    setTitle(cached.site_title);
    setSlogan(cached.site_slogan);
    setBannerUrl(cached.banner_url);
    setVideos(Array.isArray(cached.banner_videos) ? cached.banner_videos : []);
    setMediaVersion(cached.updated_at || "");
  }, []);

  const [bufferVideos, setBufferVideos] = useState<[number, number]>([0, -1]);
  const [visibleBuffer, setVisibleBuffer] = useState(0);
  const [bufferReady, setBufferReady] = useState([false, false]);
  const [hiddenMounted, setHiddenMounted] = useState(false);
  const bufferRefs = useRef<(HTMLVideoElement | null)[]>([null, null]);
  const [videoFailed, setVideoFailed] = useState(false);
  const videoErrorRetriesRef = useRef([0, 0]);
  const autoplayRetryTimersRef = useRef<number[]>([]);
  const [resolvedBufferUrls, setResolvedBufferUrls] = useState<[string | null, string | null]>([null, null]);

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

  // Source de vérité : TanStack Query.
  // - cache serveur (mémoire du worker) sur fetchSiteSettings
  // - cache client persistant (localStorage) via QueryPersistence
  // La bannière changeant très rarement, elle reste fraîche 15 min et n'est
  // jamais refetchée au focus : zéro requête sur les visites suivantes.
  const queryClient = useQueryClient();
  const { data: bannerSettings, refetch: refetchBanner } = useQuery(bannerSettingsQuery());

  useEffect(() => {
    if (!bannerSettings) return;
    const s = normalizeSettings(bannerSettings);
    applySettings(s);
    // On tient à jour le cache legacy partagé par les autres écrans.
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      const prev = raw ? JSON.parse(raw) : {};
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ...prev, ...s }));
    } catch { void 0; }
  }, [bannerSettings, applySettings]);

  useEffect(() => {
    const forceRefresh = () => {
      void refetchBanner();
      setBufferReady([false, false]);
      setVideoFailed(false);
      videoErrorRetriesRef.current = [0, 0];
      bufferRefs.current.forEach((v) => {
        if (v) {
          prepareVideoElement(v);
          try { v.load(); v.play().catch(() => {}); } catch { void 0; }
        }
      });
    };
    // Retour depuis le bfcache : on relance juste la lecture vidéo,
    // les données viennent du cache Query (pas de requête si encore fraîche).
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) forceRefresh();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [refetchBanner]);


  useEffect(() => {
    const refreshFromLocalCache = () => applySettings(getCached());
    // Un enregistrement admin (et lui seul) invalide le cache Query.
    const onAdminSaved = () => {
      void queryClient.invalidateQueries({ queryKey: SITE_SETTINGS_QUERY_KEY });
    };
    window.addEventListener("site-settings-cache-updated", refreshFromLocalCache);
    window.addEventListener("site-settings-saved", onAdminSaved);
    return () => {
      window.removeEventListener("site-settings-cache-updated", refreshFromLocalCache);
      window.removeEventListener("site-settings-saved", onAdminSaved);
    };
  }, [applySettings, queryClient]);

  const videosKey = videos.join("|");
  useEffect(() => {
    if (videos.length > 0) {
      setBufferVideos(videos.length > 1 ? [0, 1] : [0, 0]);
      setVisibleBuffer(0);
      setBufferReady([false, false]);
      setHiddenMounted(false);
      setVideoFailed(false);
      videoErrorRetriesRef.current = [0, 0];
    } else {
      setBufferVideos([0, -1]);
      setVisibleBuffer(0);
      setBufferReady([false, false]);
      setHiddenMounted(false);
    }
  }, [videosKey]);

  const hasVideo = videos.length > 0;
  // 4.146.7 — Hauteur de la bannière = proportions réelles du média (image ou vidéo), sous la
  // barre d'état : le visuel s'affiche en entier au lieu d'être rogné en haut et en bas
  // (avant : 160 px fixes, barre d'état comprise). Plafond : 60 % de la hauteur de l'écran.
  const [mediaRatio, setMediaRatio] = useState(9 / 16);
  const rememberRatio = (w: number, h: number) => {
    if (w > 0 && h > 0) setMediaRatio(Math.min(1.5, Math.max(0.2, h / w)));
  };

  const getRawBufferUrl = (bufIdx: number) => {
    const videoIdx = bufferVideos[bufIdx];
    if (videoIdx < 0 || !videos[videoIdx]) return null;
    return proxifyUrl(withCacheVersion(videos[videoIdx]) || videos[videoIdx]);
  };

  const getBufferUrl = (bufIdx: number) => {
    const raw = getRawBufferUrl(bufIdx);
    if (!raw) return null;
    return resolvedBufferUrls[bufIdx] || peekCachedUrl(raw) || raw;
  };

  useEffect(() => {
    if (!hasVideo) {
      setResolvedBufferUrls([null, null]);
      return;
    }

    let cancelled = false;
    const rawUrls: [string | null, string | null] = [getRawBufferUrl(0) ?? null, getRawBufferUrl(1) ?? null];
    setResolvedBufferUrls([null, null]);

    rawUrls.forEach((raw, idx) => {
      if (!raw) return;
      const memoryCached = peekCachedUrl(raw);
      if (memoryCached) {
        setResolvedBufferUrls((prev) => {
          const next = [...prev] as [string | null, string | null];
          next[idx] = memoryCached;
          return next;
        });
        return;
      }
      void getCachedUrlFromDisk(raw).then((cachedUrl) => {
        if (cancelled) return;
        const nextUrl = cachedUrl || raw;
        setResolvedBufferUrls((prev) => {
          if (prev[idx] === nextUrl) return prev;
          const next = [...prev] as [string | null, string | null];
          next[idx] = nextUrl;
          return next;
        });
      });
    });

    return () => { cancelled = true; };
  }, [hasVideo, videosKey, mediaVersion, bufferVideos, visibleBuffer]);

  const prepareVideoElement = (el: HTMLVideoElement | null) => {
    if (!el) return;
    el.muted = true;
    el.defaultMuted = true;
    el.autoplay = true;
    el.playsInline = true;
    el.setAttribute("muted", "");
    el.setAttribute("autoplay", "");
    el.setAttribute("playsinline", "");
    el.setAttribute("webkit-playsinline", "");
  };

  const requestBufferPlay = (bufIdx: number) => {
    const el = bufferRefs.current[bufIdx];
    if (!el || !getBufferUrl(bufIdx)) return;
    prepareVideoElement(el);
    if (el.readyState === 0) {
      try { el.load(); } catch { void 0; }
    }
    el.play().catch(() => {});
  };

  const clearAutoplayRetries = () => {
    autoplayRetryTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    autoplayRetryTimersRef.current = [];
  };

  const scheduleVisibleBufferPlay = () => {
    clearAutoplayRetries();
    requestBufferPlay(visibleBuffer);
    autoplayRetryTimersRef.current = [window.setTimeout(() => requestBufferPlay(visibleBuffer), 500)];
  };

  // `resize: contain` conserve le rapport d'origine de la photo. En `cover`
  // sans hauteur, le transformateur recadre l'image (ex. 1776x576 -> 1200x576),
  // ce qui donnait une photo « zoomée » par rapport à la vidéo.
  const versionedBannerUrl = proxifyUrl(
    withCacheVersion(optimizedStorageUrl(bannerUrl, { width: 1200, quality: 72, resize: "contain" }))
  ) ?? null;
  const cachedBannerUrl = useCachedMediaUrl(versionedBannerUrl, { warmDelayMs: 600, promoteAfterWarm: false });

  // Chaine de repli : blob cache -> URL transformee -> URL versionnee brute -> URL d'origine.
  // Evite l'icone "image cassee" quand le transformer storage ou un blob perime echoue.
  const bannerFallbacks = [
    versionedBannerUrl,
    proxifyUrl(withCacheVersion(bannerUrl, mediaVersion) || "") || null,
    proxifyUrl(bannerUrl || "") || null,
  ].filter((u): u is string => Boolean(u));

  const [bannerFallbackIdx, setBannerFallbackIdx] = useState(-1);
  const [bannerBroken, setBannerBroken] = useState(false);
  const bannerKey = `${bannerUrl || ""}|${mediaVersion}`;
  const lastBannerKeyRef = useRef(bannerKey);
  if (lastBannerKeyRef.current !== bannerKey) {
    lastBannerKeyRef.current = bannerKey;
    if (bannerFallbackIdx !== -1) setBannerFallbackIdx(-1);
    if (bannerBroken) setBannerBroken(false);
  }

  const bannerDisplayUrl = bannerBroken
    ? undefined
    : bannerFallbackIdx >= 0
      ? bannerFallbacks[bannerFallbackIdx]
      : (cachedBannerUrl ?? versionedBannerUrl ?? undefined);

  const handleBannerError = () => {
    // Un blob: perime (session precedente) : on le jette et on repart sur le reseau.
    if (bannerFallbackIdx === -1 && bannerDisplayUrl?.startsWith("blob:") && versionedBannerUrl) {
      discardCachedObjectUrl(versionedBannerUrl);
      setBannerFallbackIdx(0);
      return;
    }
    const next = bannerFallbackIdx + 1;
    if (next < bannerFallbacks.length) setBannerFallbackIdx(next);
    else setBannerBroken(true);
  };


  const swapArmedRef = useRef(false);
  const pendingSwapRef = useRef<number | null>(null);

  const performSwap = useCallback((hiddenBuf: number) => {
    const hiddenEl = bufferRefs.current[hiddenBuf];
    if (!hiddenEl) return;
    try { hiddenEl.currentTime = 0; } catch { void 0; }
    prepareVideoElement(hiddenEl);
    hiddenEl.play().catch(() => {});

    const oldVisible = 1 - hiddenBuf;
    setVisibleBuffer(hiddenBuf);
    pendingSwapRef.current = null;

    window.setTimeout(() => {
      const oldVideo = bufferRefs.current[oldVisible];
      if (oldVideo) {
        oldVideo.pause();
        try { oldVideo.currentTime = 0; } catch { void 0; }
      }
      swapArmedRef.current = false;
    }, CROSSFADE_DURATION);
  }, []);

  const handleBufferReady = (bufIdx: number) => {
    setBufferReady((prev) => {
      if (prev[bufIdx]) return prev;
      const next = [...prev];
      next[bufIdx] = true;
      return next;
    });
    if (bufIdx === visibleBuffer) {
      requestBufferPlay(bufIdx);
    }
    if (pendingSwapRef.current === bufIdx) {
      performSwap(bufIdx);
    }
  };

  const handleTimeUpdate = (bufIdx: number) => {
    if (bufIdx !== visibleBuffer) return;
    const video = bufferRefs.current[bufIdx];
    if (!video || !video.duration || !isFinite(video.duration)) return;
    const remaining = video.duration - video.currentTime;

    if (!hiddenMounted && remaining <= 6) {
      setHiddenMounted(true);
    }

    if (swapArmedRef.current) return;
    if (remaining > CROSSFADE_LEAD_TIME) return;

    const hiddenBuf = 1 - bufIdx;
    const hiddenEl = bufferRefs.current[hiddenBuf];
    if (!hiddenEl) return;

    const currentVideoIdx = bufferVideos[bufIdx];
    const nextVideoIdx = videos.length > 1
      ? (currentVideoIdx + 1) % videos.length
      : currentVideoIdx;

    swapArmedRef.current = true;

    if (bufferVideos[hiddenBuf] === nextVideoIdx) {
      performSwap(hiddenBuf);
    } else {
      pendingSwapRef.current = hiddenBuf;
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

  const showVideo = Boolean(hasVideo && getBufferUrl(visibleBuffer) && !videoFailed);

  useEffect(() => {
    if (!hasVideo) return;
    setBufferReady((prev) => {
      const next = [...prev];
      let changed = false;
      bufferRefs.current.forEach((el, idx) => {
        prepareVideoElement(el);
        if (el && getBufferUrl(idx) && el.readyState >= 2 && !next[idx]) {
          next[idx] = true;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [hasVideo, videosKey, mediaVersion, bufferVideos, resolvedBufferUrls]);

  useEffect(() => {
    if (!showVideo) return;
    scheduleVisibleBufferPlay();
    return clearAutoplayRetries;
  }, [visibleBuffer, bufferReady, showVideo, videosKey, mediaVersion, resolvedBufferUrls]);

  useEffect(() => {
    if (!showVideo) return;
    const unlockPlayback = () => requestBufferPlay(visibleBuffer);
    const onVisibilityReady = () => {
      if (document.visibilityState === "visible") unlockPlayback();
    };
    document.addEventListener("visibilitychange", onVisibilityReady);
    window.addEventListener("focus", unlockPlayback);
    window.addEventListener("pageshow", unlockPlayback);
    document.addEventListener("pointerdown", unlockPlayback, { capture: true, passive: true });
    document.addEventListener("touchstart", unlockPlayback, { capture: true, passive: true });
    document.addEventListener("click", unlockPlayback, { capture: true, passive: true });
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityReady);
      window.removeEventListener("focus", unlockPlayback);
      window.removeEventListener("pageshow", unlockPlayback);
      document.removeEventListener("pointerdown", unlockPlayback, true);
      document.removeEventListener("touchstart", unlockPlayback, true);
      document.removeEventListener("click", unlockPlayback, true);
    };
  }, [visibleBuffer, showVideo, videosKey, mediaVersion, resolvedBufferUrls]);

  return (
    <div
      data-hero-banner
      className="hero-safe-bleed w-full py-6 px-4 flex flex-col items-center justify-center gap-1 relative isolate overflow-hidden min-h-[160px] sm:min-h-[180px] md:min-h-[220px]"
      style={
        hasVideo || bannerDisplayUrl
          ? { minHeight: `calc(var(--app-safe-top) + min(${(mediaRatio * 100).toFixed(3)}vw, 60vh))` }
          : undefined
      }
    >
      {bannerDisplayUrl && (
        <img
          data-hero-media
          key={bannerDisplayUrl}
          src={bannerDisplayUrl}
          alt=""
          className="absolute inset-x-0 w-full object-cover"
          style={{ objectPosition: "center center", top: "var(--app-safe-top)", height: "calc(100% - var(--app-safe-top))" }}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          onLoad={(e) => {
            if (!hasVideo) rememberRatio(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
            if (versionedBannerUrl) warmCacheAfterNativeLoad(versionedBannerUrl, 250);
          }}
          onError={handleBannerError}
        />

      )}
      {showVideo && [0, 1].map((bufIdx) => {
        const url = getBufferUrl(bufIdx);
        if (!url) return null;
        const isVisible = bufIdx === visibleBuffer;
        if (!isVisible && !hiddenMounted) return null;
        return (
          <video
            data-hero-media
            key={`hero-vid-${bufIdx}-${url}`}
            ref={(el) => {
              bufferRefs.current[bufIdx] = el;
              prepareVideoElement(el);
              if (el && bufIdx === visibleBuffer) requestBufferPlay(bufIdx);
            }}
            src={url}
            muted
            playsInline
            autoPlay
            preload={isVisible ? "auto" : "metadata"}
            loop={false}
            onTimeUpdate={() => handleTimeUpdate(bufIdx)}
            onCanPlay={() => handleBufferReady(bufIdx)}
            onLoadedMetadata={(e) => {
              if (isVisible) rememberRatio(e.currentTarget.videoWidth, e.currentTarget.videoHeight);
            }}
            onLoadedData={() => {
              handleBufferReady(bufIdx);
              const raw = getRawBufferUrl(bufIdx);
              if (raw) warmCacheAfterNativeLoad(raw, 1200);
            }}
            onCanPlayThrough={() => {
              handleBufferReady(bufIdx);
              const raw = getRawBufferUrl(bufIdx);
              if (raw) warmCacheAfterNativeLoad(raw, 600);
            }}
            onError={() => {
              if (!isVisible) return;
              videoErrorRetriesRef.current[bufIdx] += 1;
              if (videoErrorRetriesRef.current[bufIdx] <= 2) {
                window.setTimeout(() => requestBufferPlay(bufIdx), 250);
                return;
              }
              setVideoFailed(true);
            }}
            className={`absolute inset-x-0 w-full object-cover transition-opacity ease-in-out ${isVisible ? "opacity-100" : "opacity-0"}`}
            style={{ transitionDuration: `${CROSSFADE_DURATION}ms`, objectPosition: "center center", top: "var(--app-safe-top)", height: "calc(100% - var(--app-safe-top))" }}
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
