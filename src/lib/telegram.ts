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

function loadTelegramScript(): Promise<void> {
  if (scriptLoaded) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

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

export { loadTelegramScript };
