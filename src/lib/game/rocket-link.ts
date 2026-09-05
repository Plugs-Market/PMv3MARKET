/**
 * Ouverture du mini-jeu Rocket (jeu externe).
 *
 * Dans une Mini App Telegram, un simple `window.open` est bloqué ou ouvre un
 * onglet mort : on passe par l'API Telegram (`openTelegramLink` pour un lien
 * t.me, `openLink` sinon) et on garde un repli navigateur classique.
 */

export function isTelegramGameLink(url: string): boolean {
  return /^https:\/\/(t\.me|telegram\.me)\//i.test(url.trim());
}

export function openRocketGame(url: string) {
  const target = (url || "").trim();
  if (!target) return;
  const webApp = (window as any).Telegram?.WebApp;
  try {
    if (webApp && isTelegramGameLink(target) && typeof webApp.openTelegramLink === "function") {
      webApp.openTelegramLink(target);
      return;
    }
    if (webApp && typeof webApp.openLink === "function") {
      webApp.openLink(target, { try_instant_view: false });
      return;
    }
  } catch {
    /* repli ci-dessous */
  }
  const win = window.open(target, "_blank", "noopener,noreferrer");
  if (!win) window.location.href = target;
}
