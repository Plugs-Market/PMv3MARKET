import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

/**
 * Tracks the user's IP on every navigation (real-time).
 * The IP is encrypted server-side (AES-GCM) before being stored.
 * Throttled to avoid spamming the edge function on rapid navigation.
 */
const IpTracker = () => {
  const location = useLocation();
  const lastSentAtRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);

  useEffect(() => {
    const now = Date.now();
    if (inFlightRef.current) return;
    if (now - lastSentAtRef.current < 15_000) return;

    try {
      const token = localStorage.getItem("plugs_market_token");
      const tg = (window as any)?.Telegram?.WebApp;
      try { tg?.ready?.(); } catch {}
      const tgChatId: number | undefined = tg?.initDataUnsafe?.user?.id;
      const initData: string | undefined = tg?.initData || undefined;

      if (!token && !tgChatId && !initData) return;

      inFlightRef.current = true;
      lastSentAtRef.current = now;
      supabase.functions
        .invoke("track-ip", {
          body: {
            session_token: token || undefined,
            telegram_chat_id: tgChatId || undefined,
            telegram_init_data: initData || undefined,
            path: location.pathname,
          },
        })
        .catch(() => {})
        .finally(() => {
          inFlightRef.current = false;
        });
    } catch {
      inFlightRef.current = false;
    }
  }, [location.pathname]);

  return null;
};

export default IpTracker;
