import { createServerFn } from "@tanstack/react-start";

export const fetchSiteSettings = createServerFn({ method: "POST" })
  .inputValidator((data: { since?: string | null } | undefined) => ({
    since: typeof data?.since === "string" ? data.since.substring(0, 40) : null,
  }))
  .handler(async ({ data }) => {
    const { getSiteSettings } = await import("./site-public.server");
    return getSiteSettings(data?.since ?? null);
  });

export const fetchSocialLinks = createServerFn({ method: "POST" }).handler(async () => {
  const { getSocialLinks } = await import("./site-public.server");
  return getSocialLinks();
});

export const fetchPublicTheme = createServerFn({ method: "POST" }).handler(async () => {
  const { getPublicTheme } = await import("./site-public.server");
  return getPublicTheme();
});

export const fetchDefaultThemeSlug = createServerFn({ method: "GET" }).handler(async () => {
  const { getDefaultThemeSlug } = await import("./site-public.server");
  return getDefaultThemeSlug();
});

export const fetchPublicFaq = createServerFn({ method: "GET" }).handler(async () => {
  const { getPublicFaq } = await import("./site-public.server");
  return getPublicFaq();
});
