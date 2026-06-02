import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { loadTelegramScript } from "@/lib/telegram";

/**
 * Tracks the user's IP on every navigation (real-time).
 * Also enforces ban: if the user/telegram/visitor is banned, redirect to /banned.
 */
const VISITOR_ID_KEY = "plugs_visitor_id";
const BAN_KEY = "plugs_market_ban";

function getOrCreateVisitorId(): string {
  try {
    let id = localStorage.getItem(VISITOR_ID_KEY);
    if (!id) {
      id = (crypto as any)?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(VISITOR_ID_KEY, id);
    }
    return id;
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

const IpTracker = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const lastSentAtRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);

  // Enforce existing ban immediately on mount/navigation (before edge response)
  useEffect(() => {
    if (location.pathname === "/banned") return;
    try {
      const raw = localStorage.getItem(BAN_KEY);
      if (!raw) return;
      const ban = JSON.parse(raw);
      if (ban?.until && new Date(ban.until).getTime() <= Date.now()) {
        localStorage.removeItem(BAN_KEY);
        return;
      }
      navigate("/banned", { replace: true });
    } catch {}
  }, [location.pathname, navigate]);

  useEffect(() => {
    let cancelled = false;

    const track = async () => {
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
      const visitorId = getOrCreateVisitorId();

      inFlightRef.current = true;
      lastSentAtRef.current = now;
      supabase.functions
        .invoke("track-ip", {
          body: {
            session_token: token || undefined,
            telegram_chat_id: tgChatId || undefined,
            telegram_init_data: initData || undefined,
            telegram_user: tgUser || undefined,
            visitor_id: visitorId,
            path: `${location.pathname}${location.search}`,
          },
        })
        .then(({ data }) => {
          if (cancelled) return;
          if (data?.banned && data?.ban) {
            try {
              localStorage.setItem(BAN_KEY, JSON.stringify(data.ban));
            } catch {}
            if (location.pathname !== "/banned") {
              navigate("/banned", { replace: true });
            }
          } else {
            try { localStorage.removeItem(BAN_KEY); } catch {}
          }
        })
        .catch(() => {})
        .finally(() => {
          inFlightRef.current = false;
        });
    };

    track();
    return () => {
      cancelled = true;
    };
  }, [location.pathname, location.search, navigate]);

  return null;
};

export default IpTracker;

