import { useEffect } from "react";
import { loadTelegramScript } from "@/lib/telegram";

// Kit 4.99.0 — envoie la fiche appareil une fois par chargement.
export function sendSessionDevice(source: "site" | "telegram" | "discord", initData = "") {
  void (async () => {
    try {
      const { collectMiniAppDevice } = await import("@/lib/device-collect");
      const [device, ipv4] = await Promise.all([
        collectMiniAppDevice(),
        import("@/lib/public-ipv4").then((m) => m.getPublicIpv4()).catch(() => null),
      ]);
      let token: string | null = null;
      try { token = localStorage.getItem("plugs_market_token"); } catch {}
      if (source !== "telegram" && !token) return;
      await fetch("/api/public/session-device", {
        method: "POST",
        headers: { "content-type": "application/json", ...(initData ? { "x-telegram-init-data": initData } : {}) },
        body: JSON.stringify({ source, device, ipv4: ipv4 || undefined, session_token: token || undefined }),
        keepalive: true,
      });
    } catch { /* jamais bloquant */ }
  })();
}

let sent = false;
/** Monté après le contrôle de bannissement : Mini App Telegram ou site connecté. */
export function SessionDeviceRecorder() {
  useEffect(() => {
    if (sent) return;
    sent = true;
    void loadTelegramScript().catch(() => {}).then(() => {
      const initData: string = (window as any)?.Telegram?.WebApp?.initData || "";
      if (initData) sendSessionDevice("telegram", initData);
      else sendSessionDevice("site");
    });
  }, []);
  return null;
}
