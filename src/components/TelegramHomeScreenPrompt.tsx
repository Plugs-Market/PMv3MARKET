/**
 * Kit 4.103.0 — Proposition « Ajouter à l'écran d'accueil » dans la Mini App Telegram
 * (Bot API 8.0 : addToHomeScreen / checkHomeScreenStatus). Réglages : site_settings.pwa_tg_*.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { siteSettingsQuery } from "@/lib/publicQueries";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";
import { isHomeScreenMarked, setHomeScreenMarked } from "@/lib/telegramHomeScreen";

const DISMISS_KEY = "tg_homescreen_dismissed_at";

export default function TelegramHomeScreenPrompt() {
  const { data: s } = useQuery(siteSettingsQuery());
  const [show, setShow] = useState(false);

  const enabled = s?.["pwa_tg_enabled"] === true;
  const auto = s?.["pwa_tg_auto"] !== false;
  const delay = Math.max(0, Number(s?.["pwa_tg_delay_s"] ?? 4)) * 1000;
  const redisplayDays = Math.max(0, Number(s?.["pwa_tg_redisplay_days"] ?? 7));

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wa: any;
    const onAdded = () => { setHomeScreenMarked(true); setShow(false); };
    const start = () => {
      wa = (window as any).Telegram?.WebApp;
      if (!wa || typeof wa.addToHomeScreen !== "function") return false;
      try { if (typeof wa.isVersionAtLeast === "function" && !wa.isVersionAtLeast("8.0")) return true; } catch { return true; }
      const qs = new URLSearchParams(location.search);
      const startParam = String(wa.initDataUnsafe?.start_param || qs.get("tgWebAppStartParam") || "");
      const viaLink = startParam === "install" || qs.get("install") === "1";
      // Le lien d'installation remet la mémoire de l'appareil à zéro (réinstallation / test).
      if (viaLink) setHomeScreenMarked(false);
      if (!viaLink && !auto) return true;
      if (!viaLink) {
        const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
        if (at && Date.now() - at < redisplayDays * 86_400_000) return true;
      }
      try { wa.onEvent?.("homeScreenAdded", onAdded); } catch { /* ignore */ }
      const go = (status?: string) => {
        if (cancelled || status === "unsupported") return;
        if (status === "added") setHomeScreenMarked(true);
        if (status === "missed") setHomeScreenMarked(false);
        // Déjà installée (Telegram ou mémoire de l'appareil) : via le lien, on propose quand même.
        if ((status === "added" || isHomeScreenMarked()) && !viaLink) return;
        timer = setTimeout(() => setShow(true), viaLink ? 600 : delay);
      };
      try {
        if (typeof wa.checkHomeScreenStatus === "function") wa.checkHomeScreenStatus((st: string) => go(st));
        else go();
      } catch { go(); }
      return true;
    };
    let tries = 0;
    const poll = setInterval(() => { if (start() || ++tries > 20) clearInterval(poll); }, 300);
    return () => {
      cancelled = true;
      clearInterval(poll);
      if (timer) clearTimeout(timer);
      try { wa?.offEvent?.("homeScreenAdded", onAdded); } catch { /* ignore */ }
    };
  }, [enabled, auto, delay, redisplayDays]);

  if (!show) return null;

  const title = (s?.["pwa_tg_title"] as string) || "Ajouter à l'écran d'accueil";
  const text = (s?.["pwa_tg_text"] as string) || "Ouvre la boutique en un geste depuis l'écran d'accueil de ton téléphone.";
  const button = (s?.["pwa_tg_button"] as string) || "Ajouter";

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setShow(false);
  };
  const add = () => {
    try { (window as any).Telegram?.WebApp?.addToHomeScreen(); } catch { /* ignore */ }
    setShow(false);
  };

  return (
    <div className="fixed inset-x-3 bottom-24 z-[60] rounded-2xl border border-border bg-card/95 p-4 shadow-lg backdrop-blur">
      <button onClick={dismiss} aria-label="Fermer" className="absolute right-3 top-3 text-muted-foreground">
        <X className="h-4 w-4" />
      </button>
      <p className="pr-6 font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
      <div className="mt-3 flex gap-2">
        <Button className="flex-1" onClick={add}>{button}</Button>
        <Button variant="outline" onClick={dismiss}>Plus tard</Button>
      </div>
    </div>
  );
}
