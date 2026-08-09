import { createServerFn } from "@tanstack/react-start";

/** Métadonnées SEO servies au rendu SSR (lecture publique, sans secret). */
export const fetchSeoHead = createServerFn({ method: "GET" }).handler(async () => {
  const { loadSeoSettings, buildSeoHead } = await import("./seo.server");
  const settings = await loadSeoSettings();
  return buildSeoHead(settings);
});
