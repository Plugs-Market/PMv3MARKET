import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { loadTelegramScript } from "@/lib/telegram";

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
    let cancelled = false;
    let retryTimer: number | undefined;

    const track = async (attempt = 0) => {
      if (cancelled || inFlightRef.current) return;
      const now = Date.now();
      if (now - lastSentAtRef.current < 15_000) return;

      await loadTelegramScript();
      if (cancelled) return;

      const token = localStorage.getItem("plugs_market_token");
      const tg = (window as any)?.Telegram?.WebApp;
      try { tg?.ready?.(); } catch {}
      const tgUser = tg?.initDataUnsafe?.user;
      const tgChatId: number | undefined = tgUser?.id;
      const initData: string | undefined = tg?.initData || undefined;

      if (!token && !tgChatId && !initData) {
        if (attempt < 8) retryTimer = window.setTimeout(() => track(attempt + 1), 600);
        return;
      }

      inFlightRef.current = true;
      lastSentAtRef.current = now;
      supabase.functions
        .invoke("track-ip", {
          body: {
            session_token: token || undefined,
            telegram_chat_id: tgChatId || undefined,
            telegram_init_data: initData || undefined,
            telegram_user: tgUser || undefined,
            path: `${location.pathname}${location.search}`,
          },
        })
        .catch(() => {})
        .finally(() => {
          inFlightRef.current = false;
        });
    };

    track();
    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [location.pathname, location.search]);

  return null;
};

export default IpTracker;
