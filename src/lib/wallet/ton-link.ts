/**
 * Ouverture d'un lien de paiement TON.
 *
 * Le schéma `ton://` n'est pas géré par les webviews (Mini App Telegram,
 * navigateurs in-app) : le clic ne fait rien. On convertit donc le deep-link
 * en lien universel https Tonkeeper, ouvert via l'API Telegram quand elle est
 * disponible, sinon dans un nouvel onglet.
 */

export function tonUniversalLink(link: string): string {
  if (!link) return link;
  if (link.startsWith("https://")) return link;
  if (link.startsWith("ton://transfer/")) {
    return link.replace("ton://transfer/", "https://app.tonkeeper.com/transfer/");
  }
  return link;
}

export function openTonPayment(link: string) {
  const url = tonUniversalLink(link);
  const webApp = (window as any).Telegram?.WebApp;
  try {
    if (webApp?.openLink) {
      webApp.openLink(url, { try_instant_view: false });
      return;
    }
  } catch {
    /* fallback ci-dessous */
  }
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) window.location.href = url;
}
