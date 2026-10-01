/**
 * Liens du thème Bulles : toujours les adresses normales.
 * L'aperçu d'un thème passe par « ?apercu=<slug> » (voir themes/preview.ts), sans pages en double.
 */
export const blogBase = (_currentPath?: string) => "/blog";
export const productPath = (_currentPath: string, id: string) => `/product/${id}`;
