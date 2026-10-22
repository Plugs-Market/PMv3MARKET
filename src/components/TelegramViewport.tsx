import { useEffect, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { isTelegramContext, loadTelegramScript, telegramReady, telegramExpandAndLock, applyTelegramSafeAreaVars, telegramShowBackButton, telegramHideBackButton, telegramShowSettingsButton, requestBotWriteAccess } from "@/lib/telegram";
import { markTelegramWriteAccess } from "@/lib/telegram-gate/telegram-gate.functions";

/** Routes considérées comme l’accueil : le bouton « Retour » natif y est masqué. */
const HOME_PATHS = new Set(["/", "/index"]);

/** Thème Bulles : Avis, Profil… vivent sur « /?tab=… » mais sont des pages internes (bouton Retour). */
const bubblesTab = () => {
  if (typeof document === "undefined" || !document.body.classList.contains("theme-bubbles")) return null;
  const t = new URLSearchParams(window.location.search).get("tab");
  return t && t !== "menu" ? t : null;
};
const isHome = (path: string) => HOME_PATHS.has(path) && !bubblesTab();
// Le thème peut s'appliquer après le premier rendu : on relance la synchro.
const THEME_RETRY = [300, 1200];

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
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const navigate = useNavigate();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isTelegramContext()) {
      applyTelegramSafeAreaVars();
      return;
    }

    let cancelled = false;
    const timers: number[] = [];
    // Réserve la bande native même si le SDK arrive après le premier rendu.
    applyTelegramSafeAreaVars();

    const apply = () => {
      if (cancelled) return;
      telegramReady();
      telegramExpandAndLock();
      applyTelegramSafeAreaVars();
      // Affiche le bouton « … » afin que le menu d'action natif (ajout à
      // l'écran d'accueil, ouvrir le bot, etc.) reste accessible.
      telegramShowSettingsButton();
      requestBotWriteAccess((initData) => { markTelegramWriteAccess({ data: { initData } }).catch(() => {}); });
      // Le SDK peut se charger après le premier rendu : resynchronise le
      // bouton natif Retour/Fermer selon la page courante.
      if (isHome(window.location.pathname)) {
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
    window.addEventListener("resize", onSafeArea);
    window.addEventListener("orientationchange", onSafeArea);

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onSafeArea);
      window.removeEventListener("orientationchange", onSafeArea);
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
    const w = window as any;
    const tabBack = (HOME_PATHS.has(pathname) && bubblesTab()) || (pathname === "/avis" && document.body.classList.contains("theme-bubbles"));
    // Retour depuis Avis / Profil Bulles : revient à la Boutique (l'historique peut être vide).
    const own = !w.__tgBackButtonOverride || w.__tgBackButtonOverride.__bubblesTab;
    if (tabBack && own) { const fn: any = () => navigate({ to: "/" }); fn.__bubblesTab = true; w.__tgBackButtonOverride = fn; }
    else if (!tabBack && w.__tgBackButtonOverride?.__bubblesTab) delete w.__tgBackButtonOverride;
    if (isHome(pathname)) {
      telegramHideBackButton();
    } else {
      telegramShowBackButton();
    }
  }, [pathname, search, navigate, tick]);

  useEffect(() => {
    const ts = THEME_RETRY.map((d) => window.setTimeout(() => setTick((n) => n + 1), d));
    return () => ts.forEach(clearTimeout);
  }, [pathname, search]);

  return null;
}
