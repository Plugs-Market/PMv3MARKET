import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "@/lib/router-compat";
import { loadTelegramScript } from "@/lib/telegram";
import { getDeviceFingerprint } from "@/lib/deviceFingerprint";

/**
 * Tracks the user's IP on every navigation (real-time).
 * Also enforces ban: if the user/telegram/visitor is banned, redirect to /banned.
 *
 * Calls track-ip via fetch with credentials so the httpOnly visitor cookie
 * (Set-Cookie returned by the edge function) is persisted across visits.
 */
const BAN_KEY = "plugs_market_ban";

const TRACK_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/track-ip`;
const ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

const IpTracker = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const lastSentAtRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);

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

      inFlightRef.current = true;
      lastSentAtRef.current = now;

      try {
        const fp = await getDeviceFingerprint().catch(() => null);
        const res = await fetch(TRACK_URL, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            apikey: ANON_KEY,
            Authorization: `Bearer ${ANON_KEY}`,
          },
          body: JSON.stringify({
            session_token: token || undefined,
            telegram_init_data: initData || undefined,
            path: `${location.pathname}${location.search}`,
            fp_canvas: fp?.canvas,
            fp_webgl: fp?.webgl,
            fp_audio: fp?.audio,
            fp_env: fp?.env,
            fp_install_id: fp?.install_id,
            fp_combined: fp?.combined,
          }),
        });
        const data = await res.json().catch(() => null);
        if (cancelled || !data) return;
        if (data.banned && data.ban) {
          try { localStorage.setItem(BAN_KEY, JSON.stringify(data.ban)); } catch {}
          if (location.pathname !== "/banned") navigate("/banned", { replace: true });
        } else {
          try { localStorage.removeItem(BAN_KEY); } catch {}
        }
      } catch {
        /* ignore network errors */
      } finally {
        inFlightRef.current = false;
      }
    };

    track();
    return () => { cancelled = true; };
  }, [location.pathname, location.search, navigate]);

  return null;
};

export default IpTracker;
