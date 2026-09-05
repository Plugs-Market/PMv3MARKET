import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { isTelegramContext, loadTelegramScript, telegramReady, telegramExpandAndLock, applyTelegramSafeAreaVars, telegramShowBackButton, telegramHideBackButton, telegramShowSettingsButton } from "@/lib/telegram";

/** Routes considérées comme l’accueil : le bouton « Retour » natif y est masqué. */
const HOME_PATHS = new Set(["/", "/index"]);

/**
 * Monté à la racine : garantit que TOUTE page ouverte dans une Mini App
 * Telegram (y compris via les boutons des messages de bienvenue) passe en
 * plein écran, et publie les variables CSS de zone sûre Telegram afin que les
 * en-têtes ne passent pas sous les boutons natifs (Fermer / … ).
 *
 * L’ajout à l’écran d’accueil n’est jamais déclenché automatiquement :
 * l’utilisateur doit le faire manuellement depuis le menu « … » de Telegram.
 */
export default function TelegramViewport() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isTelegramContext()) {
      applyTelegramSafeAreaVars();
      return;
    }

    let cancelled = false;
    const timers: number[] = [];

    const apply = () => {
      if (cancelled) return;
      telegramReady();
      telegramExpandAndLock();
      applyTelegramSafeAreaVars();
      // Affiche le bouton « … » afin que le menu d'action natif (ajout à
      // l'écran d'accueil, ouvrir le bot, etc.) reste accessible.
      telegramShowSettingsButton();
      // Le SDK peut se charger après le premier rendu : resynchronise le
      // bouton natif Retour/Fermer selon la page courante.
      if (HOME_PATHS.has(window.location.pathname)) {
        telegramHideBackButton();
      } else {
        telegramShowBackButton();
      }
    };

    const onSafeArea = () => applyTelegramSafeAreaVars();

    void loadTelegramScript().then(() => {
      if (cancelled) return;
      apply();
      // Le SDK / le client peut s'initialiser tardivement : quelques relances.
      [150, 400, 900, 1800].forEach((delay) => {
        timers.push(window.setTimeout(apply, delay));
      });

      const webApp = (window as any).Telegram?.WebApp;
      if (webApp?.onEvent) {
        webApp.onEvent("viewportChanged", apply);
        webApp.onEvent("fullscreenChanged", apply);
        webApp.onEvent("safeAreaChanged", onSafeArea);
        webApp.onEvent("contentSafeAreaChanged", onSafeArea);
      }
    });

    const onVisibility = () => {
      if (document.visibilityState === "visible") apply();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      document.removeEventListener("visibilitychange", onVisibility);
      const webApp = (window as any).Telegram?.WebApp;
      if (webApp?.offEvent) {
        webApp.offEvent("viewportChanged", apply);
        webApp.offEvent("fullscreenChanged", apply);
        webApp.offEvent("safeAreaChanged", onSafeArea);
        webApp.offEvent("contentSafeAreaChanged", onSafeArea);
      }
    };
  }, []);

  // Réapplique à chaque changement de route (certains clients réduisent la vue),
  // et bascule le bouton natif Telegram : « Retour » sur les pages internes,
  // « Fermer » sur la page d’accueil.
  useEffect(() => {
    if (typeof window === "undefined" || !isTelegramContext()) return;
    telegramExpandAndLock();
    applyTelegramSafeAreaVars();
    if (HOME_PATHS.has(pathname)) {
      telegramHideBackButton();
    } else {
      telegramShowBackButton();
    }
  }, [pathname]);

  return null;
}
