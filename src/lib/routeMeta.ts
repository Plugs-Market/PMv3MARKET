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
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
  };
}

/**
 * Pages utilitaires (auth, vérifications, invitations) :
 * titre propre mais exclues de l'indexation.
 */
export function privateMeta(title: string, description: string) {
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: "noindex, nofollow" },
    ],
  };
}
