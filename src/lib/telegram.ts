export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
}

let scriptLoaded = false;
let scriptPromise: Promise<void> | null = null;

/**
 * Le SDK Telegram ne doit être chargé QUE dans un vrai contexte Telegram.
 *
 * Chargé ailleurs (navigateur classique, webview Lovable, iframe de
 * prévisualisation), il installe un écouteur `message` global et renvoie en
 * boucle des `postMessage` vers la fenêtre parente : cela pollue le pont de
 * communication de l'hôte (messages « Unknown message type »), peut geler ou
 * faire planter la webview et n'apporte strictement rien.
 */
export function isTelegramContext(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  try {
    if (w.Telegram?.WebApp?.initData) return true;
    if (w.TelegramWebviewProxy || w.TelegramWebviewProxyProto) return true;
    if (/Telegram/i.test(navigator.userAgent || "")) return true;
    const qs = window.location.search.replace(/^\?/, "");
    const hash = window.location.hash.replace(/^#/, "");
    for (const source of [qs, hash]) {
      if (!source) continue;
      const params = new URLSearchParams(source);
      if (params.get("tgWebAppData") || params.get("tgWebAppPlatform") || params.get("initData")) {
        return true;
      }
    }
  } catch {
    /* ignore */
  }
  return false;
}

function loadTelegramScript(): Promise<void> {
  if (scriptLoaded) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  if (typeof window === "undefined") return Promise.resolve();
  // Hors Telegram : on ne charge jamais le SDK (webview Lovable, navigateur, iframe).
  if (!isTelegramContext()) return Promise.resolve();

  scriptPromise = new Promise((resolve) => {
    // If already available (e.g. loaded externally)
    if ((window as any).Telegram?.WebApp) {
      scriptLoaded = true;
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.onload = () => {
      scriptLoaded = true;
      resolve();
    };
    script.onerror = () => {
      scriptLoaded = true; // mark done even on error
      resolve();
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}


let lastDetectSignature = "";

export function getTelegramUser(): { user: TelegramUser | undefined; isTelegram: boolean } {
  if (typeof window === "undefined") return { user: undefined, isTelegram: false };
  const tg = (window as any).Telegram?.WebApp;
  const user: TelegramUser | undefined = tg?.initDataUnsafe?.user;
  const platform: string | undefined = tg?.platform;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const uaIsTelegram = /Telegram/i.test(ua);
  const isTelegram =
    (!!tg && (!!user || (!!platform && platform !== "unknown"))) || uaIsTelegram;
  // Log de diagnostic: uniquement en dev et uniquement quand l'état change
  if (import.meta.env.DEV) {
    const sig = `${!!tg}|${platform}|${!!user}|${uaIsTelegram}|${isTelegram}`;
    if (sig !== lastDetectSignature) {
      lastDetectSignature = sig;
      try {
        console.log("[Telegram detect]", {
          hasTg: !!tg,
          platform,
          hasUser: !!user,
          uaIsTelegram,
          isTelegram,
        });
      } catch {}
    }
  }
  return { user, isTelegram };
}

export function getTelegramInitData(): string {
  return (window as any).Telegram?.WebApp?.initData || "";
}

export function telegramReady() {
  (window as any).Telegram?.WebApp?.ready?.();
}

export function telegramExpand() {
  (window as any).Telegram?.WebApp?.expand?.();
}

/**
 * Empêche la Mini App d’être réduite par le swipe vers le bas / scroll.
 * Active aussi le plein écran si le client Telegram le supporte.
 */
export function telegramExpandAndLock() {
  const webApp = (window as any).Telegram?.WebApp;
  if (!webApp) return;
  try {
    if (typeof webApp.expand === "function") webApp.expand();
    if (typeof webApp.disableVerticalSwipes === "function") {
      webApp.disableVerticalSwipes();
    }
    if (typeof webApp.requestFullscreen === "function") {
      webApp.requestFullscreen();
    }
  } catch {
    /* certains clients Telegram n’exposent pas ces méthodes */
  }
}

/**
 * Publie sur <html> les variables CSS de zone sûre Telegram :
 * --tg-safe-top / --tg-safe-bottom (encoche système vue par Telegram)
 * --tg-content-safe-top (hauteur occupée par les boutons natifs Fermer / … )
 */
export function applyTelegramSafeAreaVars() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const set = (name: string, value: number) => {
    root.style.setProperty(name, `${Math.max(0, Math.round(value))}px`);
  };

  if (!isTelegramContext()) {
    set("--tg-safe-top", 0);
    set("--tg-safe-bottom", 0);
    set("--tg-content-safe-top", 0);
    set("--tg-inset-top", 0);
    return;
  }

  const webApp = (window as any).Telegram?.WebApp;
  const safe = webApp?.safeAreaInset ?? {};
  const content = webApp?.contentSafeAreaInset ?? {};

  const safeTop = typeof safe.top === "number" ? safe.top : 0;
  const safeBottom = typeof safe.bottom === "number" ? safe.bottom : 0;
  let contentTop = typeof content.top === "number" ? content.top : 0;

  // Certains clients n'exposent pas isFullscreen : on détecte aussi le cas où
  // la webview occupe toute la hauteur de l'écran (les boutons natifs
  // « Fermer » / « … » sont alors superposés au contenu).
  const mobilePlatform = ["android", "ios", "android_x"].includes(String(webApp?.platform ?? ""));
  const fillsScreen =
    mobilePlatform &&
    typeof window.screen?.height === "number" &&
    window.innerHeight >= window.screen.height - 4;
  const isFullscreen = !!webApp?.isFullscreen || fillsScreen;

  // Repli : en plein écran, les boutons natifs Telegram occupent ~56px
  // même lorsque le client n'expose pas contentSafeAreaInset.
  if (isFullscreen && contentTop <= 0) contentTop = 56;

  let insetTop = safeTop + contentTop;
  // Garde-fou : en plein écran mobile, jamais moins que la hauteur des
  // contrôles natifs Telegram (encoche + boutons).
  if (isFullscreen) insetTop = Math.max(insetTop, 88);

  set("--tg-safe-top", safeTop);
  set("--tg-safe-bottom", safeBottom);
  set("--tg-content-safe-top", contentTop);
  set("--tg-inset-top", insetTop);
}


/**
 * Affiche le bouton natif Telegram « Retour » en haut de la Mini App.
 * Un seul handler global : il déclenche un retour dans l'historique du
 * routeur. Ne fait rien hors contexte Telegram.
 */
export function telegramShowBackButton() {
  const webApp = (window as any).Telegram?.WebApp;
  if (!webApp?.BackButton) return;
  try {
    if (!(window as any).__tgBackButtonBound) {
      webApp.BackButton.onClick(() => {
        try {
          // Une vue superposée (ex. ticket support) peut remplacer le retour
          // d'historique par sa propre fermeture.
          const override = (window as any).__tgBackButtonOverride;
          if (typeof override === "function") {
            override();
            return;
          }
          window.history.back();
        } catch {
          /* ignore */
        }
      });
      (window as any).__tgBackButtonBound = true;
    }
    webApp.BackButton.show();
  } catch {
    /* clients Telegram anciens */
  }
}

/**
 * « Ajouter à l'écran d'accueil » natif (Bot API 8.0+).
 *
 * Le menu « … » de la Mini App affiche l'entrée « Ajouter à l'écran
 * d'accueil » uniquement si le client Telegram la supporte ET si l'app a
 * signalé la fonctionnalité via `addToHomeScreen`. On vérifie d'abord le
 * statut (`checkHomeScreenStatus`) pour ne pas rouvrir la boîte de dialogue
 * chez un utilisateur qui a déjà ajouté le raccourci, et on limite la
 * relance à une fois par semaine.
 */
const HOME_SCREEN_PROMPT_KEY = "tg_home_screen_prompt_at";
const HOME_SCREEN_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

let homeScreenChecked = false;

export function telegramSetupHomeScreenShortcut() {
  if (homeScreenChecked) return;
  const webApp = (window as any).Telegram?.WebApp;
  if (!webApp) return;
  homeScreenChecked = true;
  try {
    if (typeof webApp.addToHomeScreen !== "function") return;

    let lastPrompt = 0;
    try {
      lastPrompt = Number(localStorage.getItem(HOME_SCREEN_PROMPT_KEY) || 0);
    } catch {
      /* ignore */
    }
    if (Number.isFinite(lastPrompt) && Date.now() - lastPrompt < HOME_SCREEN_COOLDOWN_MS) return;

    const maybePrompt = (status?: string) => {
      if (status === "added" || status === "unsupported") return;
      try {
        localStorage.setItem(HOME_SCREEN_PROMPT_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
      try {
        webApp.addToHomeScreen();
      } catch {
        /* ignore */
      }
    };

    if (typeof webApp.checkHomeScreenStatus === "function") {
      webApp.checkHomeScreenStatus((status: string) => maybePrompt(status));
    } else {
      maybePrompt();
    }
  } catch {
    /* clients Telegram anciens */
  }
}

/** Masque le bouton natif « Retour » (le bouton « Fermer » réapparaît). */
export function telegramHideBackButton() {
  const webApp = (window as any).Telegram?.WebApp;
  if (!webApp?.BackButton) return;
  try {
    webApp.BackButton.hide();
  } catch {
    /* ignore */
  }
}

export { loadTelegramScript };

