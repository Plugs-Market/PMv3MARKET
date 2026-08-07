import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchBlogPosts } from "@/lib/blog/blog-public.functions";
import { fetchBlogCategories } from "@/lib/blog/blog-public.functions";
import { fetchAllReviews } from "@/lib/reviews/reviews-public.functions";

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
