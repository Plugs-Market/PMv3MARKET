import { useEffect, useMemo, useState } from "react";
import { Smartphone, X, Share, Plus, MoreVertical, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getTelegramUser, isTelegramContext } from "@/lib/telegram";
import { useQuery } from "@tanstack/react-query";
import { siteSettingsQuery } from "@/lib/publicQueries";

const CACHE_KEY = "site_settings_cache";
const DISMISS_KEY = "pwa_install_prompt_dismissed_at";
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type OS = "ios" | "android" | "other";
type Browser = "safari" | "chrome" | "firefox" | "edge" | "samsung" | "opera" | "other";

const detectEnv = (): { os: OS; browser: Browser } => {
  if (typeof navigator === "undefined") return { os: "other", browser: "other" };
  const ua = navigator.userAgent || "";

  let os: OS = "other";
  if (/iPhone|iPad|iPod/i.test(ua)) os = "ios";
  else if (/Android/i.test(ua)) os = "android";

  let browser: Browser = "other";
  // Ordre important : tester les variantes avant Chrome/Safari
  if (/SamsungBrowser/i.test(ua)) browser = "samsung";
  else if (/EdgA|EdgiOS|Edg\//i.test(ua)) browser = "edge";
  else if (/FxiOS|Firefox/i.test(ua)) browser = "firefox";
  else if (/OPR\/|Opera|OPiOS/i.test(ua)) browser = "opera";
  else if (/CriOS|Chrome/i.test(ua)) browser = "chrome";
  else if (os === "ios" && /Safari/i.test(ua)) browser = "safari";

  return { os, browser };
};

const isStandalone = () => {
  if (typeof window === "undefined") return false;
  // App installée, quel que soit le mode d'affichage choisi dans le panel (4.146.5).
  const mm = ["standalone", "fullscreen", "minimal-ui"].some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);
  const iosStandalone = (window.navigator as any).standalone === true;
  return !!mm || !!iosStandalone;
};

const readSettingEnabled = (): boolean => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return false;
    const s = JSON.parse(raw);
    return s?.pwa_install_prompt_enabled === true;
  } catch {
    return false;
  }
};

const dismissedRecently = () => {
  try {
    const v = localStorage.getItem(DISMISS_KEY);
    if (!v) return false;
    const t = Number(v);
    if (!Number.isFinite(t)) return false;
    return Date.now() - t < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
};

type StepIcon = "share" | "plus" | "menu-v" | "menu-h";

const PwaInstallPrompt = () => {
  const [enabled, setEnabled] = useState<boolean>(readSettingEnabled());
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [show, setShow] = useState(false);

  const env = useMemo(detectEnv, []);

  // Suivre les changements de cache (admin qui active l'option dans l'onglet)
  useEffect(() => {
    const onUpdate = () => setEnabled(readSettingEnabled());
    window.addEventListener("site-settings-cache-updated", onUpdate);
    window.addEventListener("storage", onUpdate);
    return () => {
      window.removeEventListener("site-settings-cache-updated", onUpdate);
      window.removeEventListener("storage", onUpdate);
    };
  }, []);

  // Source de vérité : réglages du site partagés (une seule requête pour l'app)
  const { data: siteSettings } = useQuery(siteSettingsQuery());
  useEffect(() => {
    if (!siteSettings) return;
    setEnabled(siteSettings["pwa_install_prompt_enabled"] === true);
  }, [siteSettings]);

  // Capture beforeinstallprompt (Android Chrome / Edge / Samsung, Desktop Chrome/Edge)
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  // Mini App Telegram : jamais de popup d'installation (l'app est déjà "installée"
  // dans Telegram). On teste le contexte Telegram (UA, WebView, paramètres d'URL)
  // et pas seulement le SDK, qui peut ne pas être encore initialisé.
  const inTelegram = () => {
    try {
      return isTelegramContext() || getTelegramUser().isTelegram;
    } catch {
      return false;
    }
  };

  // Décider d'afficher la popup
  useEffect(() => {
    if (!enabled) { setShow(false); return; }
    if (isStandalone()) return;
    if (inTelegram()) { setShow(false); return; }
    if (env.os === "other") return; // uniquement mobile (iOS / Android)
    if (dismissedRecently()) return;

    const delay = env.os === "ios" ? 1500 : (deferred ? 800 : 2500);
    // Re-vérification au moment de l'affichage : le SDK Telegram peut s'initialiser
    // après le premier rendu.
    const t = setTimeout(() => { if (!inTelegram()) setShow(true); }, delay);
    return () => clearTimeout(t);
  }, [enabled, deferred, env.os]);

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
    setShow(false);
  };

  const install = async () => {
    if (!deferred) return;
    try {
      await deferred.prompt();
      await deferred.userChoice;
    } catch { /* ignore */ }
    setDeferred(null);
    setShow(false);
  };

  if (!show) return null;

  // Construction d'instructions par OS + navigateur
  const canNativeInstall = !!deferred; // Android/Desktop Chromium
  const { os, browser } = env;

  let title = "Installer l'application";
  let intro = "";
  const steps: { icon: StepIcon; text: React.ReactNode }[] = [];

  if (canNativeInstall) {
    title = "Installer l'application";
    intro = "Ajoutez l'app à votre appareil en un clic pour y accéder sans navigateur.";
  } else if (os === "ios") {
    title = "Ajouter à l'écran d'accueil";
    if (browser === "safari") {
      intro = "Sur iPhone / iPad avec Safari :";
      steps.push({ icon: "share", text: <>Appuyez sur <b className="text-foreground">Partager</b> en bas de l'écran</> });
      steps.push({ icon: "plus", text: <>Choisissez <b className="text-foreground">« Sur l'écran d'accueil »</b></> });
    } else if (browser === "chrome") {
      intro = "Sur iPhone / iPad, Chrome ne permet pas d'installer en un clic :";
      steps.push({ icon: "share", text: <>Appuyez sur le bouton <b className="text-foreground">Partager</b> (icône en haut à droite)</> });
      steps.push({ icon: "plus", text: <>Faites défiler et choisissez <b className="text-foreground">« Sur l'écran d'accueil »</b></> });
    } else if (browser === "firefox") {
      intro = "Sur iPhone / iPad avec Firefox :";
      steps.push({ icon: "menu-h", text: <>Ouvrez le menu <b className="text-foreground">•••</b> en bas à droite</> });
      steps.push({ icon: "plus", text: <>Choisissez <b className="text-foreground">« Partager »</b> puis <b className="text-foreground">« Sur l'écran d'accueil »</b></> });
    } else if (browser === "edge") {
      intro = "Sur iPhone / iPad avec Edge :";
      steps.push({ icon: "menu-h", text: <>Ouvrez le menu <b className="text-foreground">•••</b> en bas</> });
      steps.push({ icon: "plus", text: <>Choisissez <b className="text-foreground">« Partager »</b> puis <b className="text-foreground">« Sur l'écran d'accueil »</b></> });
    } else {
      intro = "Sur iOS, l'installation se fait via le menu Partager :";
      steps.push({ icon: "share", text: <>Ouvrez le menu <b className="text-foreground">Partager</b> de votre navigateur</> });
      steps.push({ icon: "plus", text: <>Choisissez <b className="text-foreground">« Sur l'écran d'accueil »</b></> });
    }
  } else if (os === "android") {
    title = "Installer l'application";
    if (browser === "firefox") {
      intro = "Sur Android avec Firefox :";
      steps.push({ icon: "menu-v", text: <>Ouvrez le menu <b className="text-foreground">⋮</b> en haut à droite</> });
      steps.push({ icon: "plus", text: <>Choisissez <b className="text-foreground">« Installer »</b> ou <b className="text-foreground">« Ajouter à l'écran d'accueil »</b></> });
    } else if (browser === "samsung") {
      intro = "Sur Samsung Internet :";
      steps.push({ icon: "menu-h", text: <>Ouvrez le menu <b className="text-foreground">☰</b> en bas</> });
      steps.push({ icon: "plus", text: <>Choisissez <b className="text-foreground">« Ajouter la page à »</b> → <b className="text-foreground">« Écran d'accueil »</b></> });
    } else {
      // Chrome/Edge Android sans event (rare) ou autre
      intro = "Sur Android :";
      steps.push({ icon: "menu-v", text: <>Ouvrez le menu <b className="text-foreground">⋮</b> en haut à droite</> });
      steps.push({ icon: "plus", text: <>Choisissez <b className="text-foreground">« Installer l'application »</b> ou <b className="text-foreground">« Ajouter à l'écran d'accueil »</b></> });
    }
  }

  const renderStepIcon = (icon: StepIcon) => {
    const cls = "inline align-text-bottom text-foreground";
    if (icon === "share") return <Share size={11} className={cls} />;
    if (icon === "plus") return <Plus size={11} className={cls} />;
    if (icon === "menu-v") return <MoreVertical size={11} className={cls} />;
    return <MoreHorizontal size={11} className={cls} />;
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-[100] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pointer-events-none">
      <div className="pointer-events-auto mx-auto max-w-md rounded-2xl border border-primary/40 bg-card/95 backdrop-blur-xl shadow-2xl shadow-primary/20 p-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <Smartphone size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground">{title}</p>
            <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">{intro}</p>
            {steps.length > 0 && (
              <ol className="mt-2 space-y-1.5 text-[11px] text-muted-foreground">
                {steps.map((s, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold text-primary">{i + 1}</span>
                    <span>{renderStepIcon(s.icon)} {s.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Fermer"
            className="h-8 w-8 -mt-1 -mr-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 active:bg-muted flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
        {canNativeInstall ? (
          <div className="mt-3 flex gap-2">
            <Button size="sm" className="flex-1" onClick={install}>Installer maintenant</Button>
            <Button size="sm" variant="outline" onClick={dismiss}>Plus tard</Button>
          </div>
        ) : (
          <div className="mt-3">
            <Button size="sm" variant="outline" className="w-full" onClick={dismiss}>J'ai compris</Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default PwaInstallPrompt;
