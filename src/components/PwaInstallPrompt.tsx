import { useEffect, useState } from "react";
import { Smartphone, X, Share, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getTelegramUser } from "@/lib/telegram";
import { supabase } from "@/integrations/supabase/client";

const CACHE_KEY = "site_settings_cache";
const DISMISS_KEY = "pwa_install_prompt_dismissed_at";
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const isStandalone = () => {
  if (typeof window === "undefined") return false;
  const mm = window.matchMedia?.("(display-mode: standalone)").matches;
  // iOS Safari
  const iosStandalone = (window.navigator as any).standalone === true;
  return !!mm || !!iosStandalone;
};

const isMobileBrowser = () => {
  const ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod/i.test(ua);
};

const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent || "");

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

const PwaInstallPrompt = () => {
  const [enabled, setEnabled] = useState<boolean>(readSettingEnabled());
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [show, setShow] = useState(false);
  const [iosHint, setIosHint] = useState(false);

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

  // Source de vérité : refetch depuis le backend pour s'assurer d'avoir la valeur fraîche
  useEffect(() => {
    let mounted = true;
    supabase.functions.invoke("admin-website", { body: { action: "get_settings" } }).then(({ data }) => {
      if (!mounted) return;
      const v = data?.settings?.pwa_install_prompt_enabled === true;
      setEnabled(v);
    }).catch(() => { /* silent */ });
    return () => { mounted = false; };
  }, []);

  // Capture beforeinstallprompt (Android / Chrome / Edge)
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  // Décider d'afficher la popup
  useEffect(() => {
    if (!enabled) { setShow(false); return; }
    if (isStandalone()) return;
    if (getTelegramUser().isTelegram) return;
    if (!isMobileBrowser()) return;
    if (dismissedRecently()) return;

    // iOS : pas d'API beforeinstallprompt, on montre des instructions
    if (isIOS()) {
      const t = setTimeout(() => { setIosHint(true); setShow(true); }, 1500);
      return () => clearTimeout(t);
    }
    // Android : attendre l'event
    if (deferred) {
      const t = setTimeout(() => setShow(true), 800);
      return () => clearTimeout(t);
    }
  }, [enabled, deferred]);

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

  const title = iosHint ? "Ajouter à l'accueil" : "Installer l'application";
  const subtitle = iosHint
    ? "Sur iPhone / iPad, Safari ne permet pas d'installer automatiquement. Suivez ces deux étapes :"
    : "Votre navigateur permet d'installer l'app en un clic pour y accéder sans navigateur.";

  return (
    <div className="fixed inset-x-0 bottom-0 z-[100] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pointer-events-none">
      <div className="pointer-events-auto mx-auto max-w-md rounded-2xl border border-primary/40 bg-card/95 backdrop-blur-xl shadow-2xl shadow-primary/20 p-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <Smartphone size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground">{title}</p>
            <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
              {subtitle}
            </p>
            {iosHint && (
              <ol className="mt-2 space-y-1.5 text-[11px] text-muted-foreground">
                <li className="flex items-start gap-1.5">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold text-primary">1</span>
                  <span>Appuyez sur <Share size={11} className="inline align-text-bottom text-foreground" /> <span className="font-medium text-foreground">Partager</span>, en bas de Safari</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold text-primary">2</span>
                  <span>Choisissez <span className="font-medium text-foreground">« Sur l'écran d'accueil »</span> <Plus size={11} className="inline align-text-bottom text-foreground" /></span>
                </li>
              </ol>
            )}
          </div>
          <button type="button" onClick={dismiss} className="h-7 w-7 -mt-1 -mr-1 rounded-md text-muted-foreground hover:text-foreground flex items-center justify-center shrink-0">
            <X size={16} />
          </button>
        </div>
        {!iosHint && deferred && (
          <div className="mt-3 flex gap-2">
            <Button size="sm" className="flex-1" onClick={install}>Installer maintenant</Button>
            <Button size="sm" variant="outline" onClick={dismiss}>Plus tard</Button>
          </div>
        )}
        {iosHint && (
          <div className="mt-3">
            <Button size="sm" variant="outline" className="w-full" onClick={dismiss}>J'ai compris</Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default PwaInstallPrompt;
