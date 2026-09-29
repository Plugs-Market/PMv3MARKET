/** Kit 4.103.1 — Carte « Ajouter à l'écran d'accueil » (Profil, Mini App Telegram). */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Smartphone } from "lucide-react";
import { siteSettingsQuery } from "@/lib/publicQueries";
import { Button } from "@/components/ui/button";

export default function TelegramHomeScreenCard() {
  const { data: s } = useQuery(siteSettingsQuery());
  const [supported, setSupported] = useState(false);
  const [added, setAdded] = useState(false);
  const enabled = s?.["pwa_tg_enabled"] === true;

  useEffect(() => {
    if (!enabled) return;
    let tries = 0;
    let wa: any;
    const onAdded = () => setAdded(true);
    const init = () => {
      wa = (window as any).Telegram?.WebApp;
      if (!wa || typeof wa.addToHomeScreen !== "function" || !wa.initData) return false;
      try { if (typeof wa.isVersionAtLeast === "function" && !wa.isVersionAtLeast("8.0")) return true; } catch { return true; }
      setSupported(true);
      try { wa.onEvent?.("homeScreenAdded", onAdded); } catch { /* ignore */ }
      try {
        wa.checkHomeScreenStatus?.((st: string) => {
          if (st === "unsupported") setSupported(false);
          else setAdded(st === "added");
        });
      } catch { /* ignore */ }
      return true;
    };
    const poll = setInterval(() => { if (init() || ++tries > 20) clearInterval(poll); }, 300);
    return () => {
      clearInterval(poll);
      try { wa?.offEvent?.("homeScreenAdded", onAdded); } catch { /* ignore */ }
    };
  }, [enabled]);

  if (!enabled || !supported) return null;

  const title = (s?.["pwa_tg_title"] as string) || "Ajouter à l'écran d'accueil";
  const text = (s?.["pwa_tg_text"] as string) || "Ouvre la boutique en un geste depuis l'écran d'accueil de ton téléphone.";
  const button = (s?.["pwa_tg_button"] as string) || "Ajouter";

  return (
    <div className="p-4 rounded-2xl bg-card card-neon-border mb-3">
      <div className="flex items-start gap-3">
        <div className="h-10 w-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
          <Smartphone size={20} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground mt-1">{text}</p>
          {added && <p className="text-[11px] text-primary mt-1">Déjà sur l'écran d'accueil</p>}
        </div>
      </div>
      <Button size="sm" className="w-full mt-3" onClick={() => { try { (window as any).Telegram?.WebApp?.addToHomeScreen(); } catch { /* ignore */ } }}>
        {button}
      </Button>
    </div>
  );
}
