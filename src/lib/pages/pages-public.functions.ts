import { createServerFn } from "@tanstack/react-start";

export const fetchPublicPage = createServerFn({ method: "POST" })
  .inputValidator((input: { slug: string }) => input)
  .handler(async ({ data }) => {
    const { getPublicPage } = await import("./pages-public.server");
    return getPublicPage(data.slug);
  });

export const fetchPublicPages = createServerFn({ method: "POST" }).handler(async () => {
  const { listPublicPages } = await import("./pages-public.server");
  return listPublicPages();
});

export const fetchActiveNavMenu = createServerFn({ method: "POST" }).handler(async () => {
  const { getActiveNavMenu } = await import("./pages-public.server");
  return getActiveNavMenu();
});

export const fetchNavMenuPublic = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ data }) => {
    const { getNavMenuPublic } = await import("./pages-public.server");
    return getNavMenuPublic(data.id);
  });
