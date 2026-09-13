/**
 * Pages du site pouvant être reliées directement à un sous-domaine.
 * Partagé entre le panel admin (liste déroulante) et le serveur (validation).
 */
export const SITE_ROUTES: { path: string; label: string }[] = [
  { path: "/", label: "Accueil" },
  { path: "/cart", label: "Panier" },
  { path: "/infos", label: "Infos" },
  { path: "/blog", label: "Blog" },
  { path: "/chat", label: "Chat" },
  { path: "/games", label: "Mini-jeux" },
  { path: "/rocket", label: "Jeu Rocket" },
  { path: "/lotteries", label: "Loteries" },
  { path: "/gifts", label: "Cadeaux" },
  { path: "/referrals", label: "Parrainage" },
  { path: "/terms", label: "Conditions d'utilisation" },
  { path: "/privacy", label: "Politique de confidentialité" },
];

export function isSiteRoute(path: unknown): boolean {
  return SITE_ROUTES.some((r) => r.path === String(path ?? ""));
}
