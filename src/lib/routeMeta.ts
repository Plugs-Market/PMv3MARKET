/**
 * Métadonnées SSR partagées par les routes publiques.
 * Chaque route fournit son propre titre et sa propre description.
 */
export function pageMeta(title: string, description: string) {
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  };
}
