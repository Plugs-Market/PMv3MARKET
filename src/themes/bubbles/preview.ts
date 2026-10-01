/** Adresses d'aperçu du thème Bulles : la navigation y reste dans le thème. */
export const isBubblesPreviewPath = (path: string) =>
  ["/accueil-v2", "/avis-v2", "/boutique-v2", "/panier-v2"].includes(path) || path.startsWith("/produit-v2/");

export const productPath = (currentPath: string, id: string) =>
  isBubblesPreviewPath(currentPath) ? `/produit-v2/${id}` : `/product/${id}`;
