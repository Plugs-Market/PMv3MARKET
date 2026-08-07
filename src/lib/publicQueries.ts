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

export const blogPostsQuery = (limit = 50) =>
  queryOptions({
    queryKey: ["public", "blog-posts", limit],
    queryFn: () => fetchBlogPosts({ data: { limit } }),
    staleTime: 2 * MINUTE,
    gcTime: 10 * MINUTE,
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
    staleTime: MINUTE,
    gcTime: 10 * MINUTE,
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

export type BannerSettings = {
  site_title: string;
  site_slogan: string;
  banner_url: string | null;
  banner_videos: string[] | null;
  pwa_icon_url: string | null;
  updated_at: string | null;
};

/**
 * Réglages de la bannière d'accueil (titre, slogan, image/vidéos).
 *
 * Ils ne changent quasiment jamais : on les sert depuis le cache serveur
 * (fetchSiteSettings est mémorisé côté worker) et depuis le cache client
 * persistant. 15 min de fraîcheur + 24 h de conservation = aucune requête
 * lors des visites répétées, et invalidation immédiate à l'enregistrement admin.
 */
export const bannerSettingsQuery = () =>
  queryOptions({
    queryKey: ["public", "site-settings", "banner"],
    queryFn: async (): Promise<BannerSettings | null> => {
      const res = await fetchSiteSettings();
      const s = (res as { settings?: Record<string, unknown> | null } | null)?.settings;
      if (!s) return null;
      return {
        site_title: (s["site_title"] as string) ?? "",
        site_slogan: (s["site_slogan"] as string) ?? "",
        banner_url: (s["banner_url"] as string | null) ?? null,
        banner_videos: (s["banner_videos"] as string[] | null) ?? null,
        pwa_icon_url: (s["pwa_icon_url"] as string | null) ?? null,
        updated_at: (s["updated_at"] as string | null) ?? null,
      };
    },
    staleTime: 15 * MINUTE,
    gcTime: 24 * 60 * MINUTE,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });
