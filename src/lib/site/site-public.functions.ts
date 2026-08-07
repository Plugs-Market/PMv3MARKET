import { createServerFn } from "@tanstack/react-start";

export const fetchSiteSettings = createServerFn({ method: "POST" }).handler(async () => {
  const { getSiteSettings } = await import("./site-public.server");
  return getSiteSettings();
});

export const fetchSocialLinks = createServerFn({ method: "POST" }).handler(async () => {
  const { getSocialLinks } = await import("./site-public.server");
  return getSocialLinks();
});

export const fetchPublicTheme = createServerFn({ method: "POST" }).handler(async () => {
  const { getPublicTheme } = await import("./site-public.server");
  return getPublicTheme();
});
