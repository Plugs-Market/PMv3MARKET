/** Adresses d'aperçu du thème Bulles : la navigation y reste dans le thème. */
export const isBubblesPreviewPath = (path: string) =>
  ["/accueil-v2", "/avis-v2", "/boutique-v2", "/panier-v2", "/infos-v2", "/profil-v2", "/gifts-v2", "/loteries-v2", "/rocket-v2"].includes(path) || path.startsWith("/produit-v2/") || path === "/blog-v2" || path.startsWith("/blog-v2/");

/** Base des adresses du blog : reste dans l'aperçu Bulles si on y est. */
export const blogBase = (currentPath: string) => (currentPath.startsWith("/blog-v2") ? "/blog-v2" : "/blog");

export const productPath = (currentPath: string, id: string) =>
  isBubblesPreviewPath(currentPath) ? `/produit-v2/${id}` : `/product/${id}`;
