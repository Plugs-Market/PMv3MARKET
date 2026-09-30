/**
 * Mémoire locale (par appareil) de l'installation de la Mini App sur l'écran d'accueil.
 * Sur iOS, Telegram renvoie souvent « unknown » à checkHomeScreenStatus : on garde donc
 * notre propre trace, posée par l'événement homeScreenAdded ou par l'utilisateur.
 */
const KEY = "tg_homescreen_added";
export const TG_HOME_EVENT = "tg-homescreen-changed";

export function isHomeScreenMarked(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function setHomeScreenMarked(v: boolean) {
  try {
    if (v) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch { /* ignore */ }
  try { window.dispatchEvent(new Event(TG_HOME_EVENT)); } catch { /* ignore */ }
}
