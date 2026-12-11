import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchBlogPosts } from "@/lib/blog/blog-public.functions";
import { fetchBlogCategories } from "@/lib/blog/blog-public.functions";
import { fetchAllReviews } from "@/lib/reviews/reviews-public.functions";
import { fetchSiteSettings } from "@/lib/site/site-public.functions";

/**
 * Options de requêtes partagées pour les lectures publiques.
 *
 * Objectif : deux composants (ou deux montages) qui demandent la même donnée
 * ne déclenchent qu'UN SEUL appel serveur. React Query déduplique par clé et
 * garde la réponse fraîche pendant `staleTime`.
 */

const MINUTE = 60_000;

export const SITE_SETTINGS_QUERY_KEY = ["public", "site-settings", "full"] as const;

/**
 * Horodatage des réglages déjà connu du navigateur (posé par le script de
 * pré-boot qui lit `site_settings` en direct). Il permet au serveur de savoir
 * si sa version en mémoire est périmée.
 */
function knownSettingsVersion(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("site_settings_cache");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { updated_at?: string };
    return parsed?.updated_at || null;
  } catch {
    return null;
  }
}


/** Durée de conservation des réglages du site côté client : 30 jours. */
export const SITE_SETTINGS_MAX_AGE = 30 * 24 * 60 * 60_000;

export const blogPostsQuery = (limit = 50) =>
  queryOptions({
    queryKey: ["public", "blog-posts", limit],
    queryFn: () => fetchBlogPosts({ data: { limit } }),
    staleTime: 2 * MINUTE,
    gcTime: 24 * 60 * MINUTE,
    refetchOnWindowFocus: false,
  });

export const blogCategoriesQuery = () =>
  queryOptions({
    queryKey: ["public", "blog-categories"],
    queryFn: () => fetchBlogCategories(),
    staleTime: 10 * MINUTE,
    gcTime: 30 * MINUTE,
    refetchOnWindowFocus: false,
  });

export const allReviewsQuery = () =>
  queryOptions({
    queryKey: ["public", "all-reviews"],
    queryFn: () => fetchAllReviews(),
    staleTime: 5 * MINUTE,
    gcTime: 24 * 60 * MINUTE,
    refetchOnWindowFocus: false,
  });

export type HomeSettingsRow = {
  home_page_blocks: unknown;
  home_announcements: unknown;
  announcement_bg_color: string | null;
  announcement_text_color: string | null;
};

export const homeSettingsQuery = () =>
  queryOptions({
    queryKey: ["public", "site-settings", "home"],
    queryFn: async (): Promise<HomeSettingsRow | null> => {
      const { data } = await supabase
        .from("site_settings")
        .select("home_page_blocks, home_announcements, announcement_bg_color, announcement_text_color")
        .eq("id", 1)
        .maybeSingle();
      return (data as HomeSettingsRow | null) ?? null;
    },
    staleTime: 2 * MINUTE,
    gcTime: 15 * MINUTE,
    refetchOnWindowFocus: false,
  });

export type SiteSettingsRow = Record<string, unknown>;

/**
 * Réglages du site (titre, slogan, bannière, PWA…).
 *
 * UNE seule requête pour toute l'app : bannière, meta/PWA et prompt d'install
 * partagent cette clé. Ces réglages ne changent quasiment jamais, d'où
 * 15 min de fraîcheur, 24 h de conservation et aucun refetch au focus/montage.
 * Le cache serveur (worker) et le cache client persistant s'ajoutent par-dessus,
 * et l'enregistrement admin invalide la clé immédiatement.
 */
export const siteSettingsQuery = () =>
  queryOptions({
    queryKey: SITE_SETTINGS_QUERY_KEY,
    queryFn: async (): Promise<SiteSettingsRow | null> => {
      const res = await fetchSiteSettings({ data: { since: knownSettingsVersion() } });
      return ((res as { settings?: SiteSettingsRow | null } | null)?.settings) ?? null;
    },
    // Ces réglages sont quasi statiques : on ne les re-télécharge JAMAIS tout
    // seul. Le rafraîchissement est piloté par la détection de version
    // (`watchSiteSettingsVersion`) et par l'enregistrement admin.
    staleTime: Infinity,
    // Infinity et non SITE_SETTINGS_MAX_AGE : un gcTime de 30 jours dépasse la limite des
    // minuteurs (2^31-1 ms ≈ 24,8 jours). Node le ramenait à 1 ms (TimeoutOverflowWarning à
    // chaque page) et les navigateurs le déclenchent aussitôt : le cache était vidé tout de suite.
    // La durée de conservation sur l'appareil reste bornée par maxAge (QueryPersistence).
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    refetchOnReconnect: false,
  });

export type RocketGameSettings = {
  enabled: boolean;
  label: string;
  description: string | null;
};

/** Vue « mini-jeu Rocket » dérivée des réglages du site : zéro requête supplémentaire. */
export const rocketGameQuery = () =>
  queryOptions({
    ...siteSettingsQuery(),
    select: (s: SiteSettingsRow | null): RocketGameSettings => ({
      enabled: Boolean(s?.["rocket_enabled"]),
      label: ((s?.["rocket_game_label"] as string | null) ?? "") || "Rocket",
      description:
        ((s?.["rocket_game_description"] as string | null) ?? null) ||
        "Misez votre solde et encaissez avant l'explosion",
    }),
  });

export type BannerSettings = {
  site_title: string;
  site_slogan: string;
  banner_url: string | null;
  banner_videos: string[] | null;
  pwa_icon_url: string | null;
  updated_at: string | null;
};

/** Vue « bannière » dérivée des réglages du site : zéro requête supplémentaire. */
export const bannerSettingsQuery = () =>
  queryOptions({
    ...siteSettingsQuery(),
    select: (s: SiteSettingsRow | null): BannerSettings | null =>
      s
        ? {
            site_title: (s["site_title"] as string) ?? "",
            site_slogan: (s["site_slogan"] as string) ?? "",
            banner_url: (s["banner_url"] as string | null) ?? null,
            banner_videos: (s["banner_videos"] as string[] | null) ?? null,
            pwa_icon_url: (s["pwa_icon_url"] as string | null) ?? null,
            updated_at: (s["updated_at"] as string | null) ?? null,
          }
        : null,
  });


/**
 * Détection des changements admin sans requête supplémentaire.
 *
 * Le script de pré-boot (`head-scripts`) lance déjà, à chaque chargement, une
 * lecture minimale de `site_settings` (dont `updated_at`). On réutilise cette
 * promesse : si l'horodatage diffère de celui gardé en cache, un admin a
 * modifié les réglages → on invalide la clé pour re-télécharger. Sinon, le
 * cache persistant (30 jours) est conservé tel quel : zéro requête.
 */
export async function watchSiteSettingsVersion(queryClient: {
  getQueryData: (key: readonly unknown[]) => unknown;
  invalidateQueries: (o: { queryKey: readonly unknown[] }) => unknown;
  refetchQueries?: (o: { queryKey: readonly unknown[] }) => unknown;
}): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const inflight = (window as unknown as { __siteSettingsPromise__?: Promise<unknown> })
      .__siteSettingsPromise__;
    const fresh = (inflight ? await inflight : null) as Record<string, unknown> | null;
    if (!fresh) return;
    const cached = queryClient.getQueryData(SITE_SETTINGS_QUERY_KEY) as
      | Record<string, unknown>
      | null
      | undefined;
    if (!cached) return; // rien en cache : la requête normale s'en charge
    const a = String(cached["updated_at"] ?? "");
    const b = String(fresh["updated_at"] ?? "");
    if (a && b && a !== b) {
      // Les médias de l'ancienne bannière ne doivent plus être servis depuis le
      // cache disque : on jette leurs blobs avant de recharger les réglages.
      void discardOldBannerMedia(cached);
      queryClient.invalidateQueries({ queryKey: SITE_SETTINGS_QUERY_KEY });
      // Invalider ne suffit pas : la requête a un `staleTime` infini et n'est
      // pas refetchée au montage. On force donc une relecture réseau.
      void queryClient.refetchQueries?.({ queryKey: SITE_SETTINGS_QUERY_KEY });
    }
  } catch {
    /* pas de détection possible : on garde le cache */
  }
}

/** Supprime du cache média les blobs de l'ancienne bannière (image + vidéos). */
async function discardOldBannerMedia(oldSettings: Record<string, unknown>): Promise<void> {
  try {
    const urls: string[] = [];
    const banner = oldSettings["banner_url"];
    if (typeof banner === "string" && banner) urls.push(banner);
    const videos = oldSettings["banner_videos"];
    if (Array.isArray(videos)) {
      for (const v of videos) if (typeof v === "string" && v) urls.push(v);
    }
    if (urls.length === 0) return;
    const { discardCachedObjectUrl, removeCachedMedia } = await import("@/lib/mediaCache");
    for (const url of urls) {
      discardCachedObjectUrl(url);
      await removeCachedMedia?.(url);
    }
  } catch {
    /* cache média indisponible : sans effet */
  }
}


export const faqQuery = () =>
  queryOptions({
    queryKey: ["public", "faq"],
    queryFn: async () => (await import("@/lib/site/site-public.functions")).fetchPublicFaq().then((r) => r.items),
    staleTime: 5 * MINUTE,
    gcTime: 24 * 60 * MINUTE,
    refetchOnWindowFocus: false,
  });

export const socialLinksQuery = () =>
  queryOptions({
    queryKey: ["public", "social-links"],
    queryFn: async () =>
      (await import("@/lib/site/site-public.functions")).fetchSocialLinks().then((r) =>
        (r.links ?? []).map((l: any) => ({ id: l.id, title: l.title, url: l.url, description: l.description, icon_url: l.icon_url })),
      ),
    staleTime: 5 * MINUTE,
    gcTime: 24 * 60 * MINUTE,
    refetchOnWindowFocus: false,
  });
