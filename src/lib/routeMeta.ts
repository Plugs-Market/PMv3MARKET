/**
 * Métadonnées SSR partagées par les routes publiques.
 * 4.115.0 — Le titre et la description viennent des réglages SEO de CHAQUE
 * boutique (PMV2 KEY) lus par la route racine : chaque page ne fournit que son
 * nom ; le gabarit (%page% / %site%) et le titre du site sont appliqués ici.
 * Dans les descriptions, `{site}` est remplacé par le titre du site.
 */
import { SITE_SEO } from "@/config/site-seo";

type SeoLite = { title?: string; description?: string; titleTemplate?: string; siteName?: string } | null;
type HeadCtx = { matches?: Array<{ loaderData?: unknown }> } | undefined;

function rootSeo(ctx: HeadCtx): SeoLite {
  const m = ctx?.matches ?? [];
  for (const match of m) {
    const seo = (match?.loaderData as { seo?: SeoLite } | undefined)?.seo;
    if (seo) return seo;
  }
  return null;
}

function resolve(ctx: HeadCtx, page: string, description: string, home = false) {
  const seo = rootSeo(ctx);
  const site = seo?.siteName || seo?.title || SITE_SEO.title;
  const tpl = seo?.titleTemplate && seo.titleTemplate.includes("%page%") ? seo.titleTemplate : "%page% — %site%";
  const title = home ? site : tpl.replace(/%page%/g, page).replace(/%site%/g, site);
  const desc = home
    ? seo?.description || SITE_SEO.description || description.replace(/\{site\}/g, site)
    : description.replace(/\{site\}/g, site);
  return { title, desc };
}

export function pageMeta(ctx: HeadCtx, page: string, description: string, opts: { home?: boolean } = {}) {
  const { title, desc } = resolve(ctx, page, description, opts.home);
  return {
    meta: [
      { title },
      { name: "description", content: desc },
      { property: "og:title", content: title },
      { property: "og:description", content: desc },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: desc },
    ],
  };
}

/** Pages utilitaires : titre propre mais exclues de l'indexation. */
export function privateMeta(ctx: HeadCtx, page: string, description: string) {
  const { title, desc } = resolve(ctx, page, description);
  return {
    meta: [
      { title },
      { name: "description", content: desc },
      { name: "robots", content: "noindex, nofollow" },
    ],
  };
}
