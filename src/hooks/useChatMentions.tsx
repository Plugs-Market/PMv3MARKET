import { useEffect, useState, useCallback, useRef } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { getTelegramUser, getTelegramInitData } from "@/lib/telegram";

const STORAGE_KEY = "plugs_market_chat_last_seen";
const POLL_INTERVAL = 30_000; // 30s fallback poll

interface ChatMessage {
  id: string;
  user_id: string;
  username: string;
  content: string;
  message_type: string;
  created_at: string;
  reply_to_id?: string | null;
  reply_to_username?: string | null;
  reply_to_content?: string | null;
}

const getLastSeen = (): number => {
  const v = localStorage.getItem(STORAGE_KEY);
  return v ? parseInt(v, 10) || 0 : 0;
};

const setLastSeenNow = () => {
  localStorage.setItem(STORAGE_KEY, String(Date.now()));
};

const normalize = (s: string) => s.replace(/^@/, "").trim().toLowerCase();

const isMentionOrReply = (
  msg: ChatMessage,
  myNames: string[],
  myClientId: string | null,
): boolean => {
  if (myClientId && msg.user_id === myClientId) return false;
  const names = myNames.map(normalize).filter(Boolean);
  if (names.length === 0) return false;

  // Reply to one of my messages
  if (msg.reply_to_username && names.includes(normalize(msg.reply_to_username))) {
    return true;
  }
  // Mention "@name" in text content
  if (msg.message_type === "text" && msg.content) {
    for (const name of names) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(^|[^a-z0-9_])@${escaped}([^a-z0-9_]|$)`, "i");
      if (re.test(msg.content)) return true;
    }
  }
  return false;
};

export const useChatMentions = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [count, setCount] = useState(0);
  const fetchingRef = useRef(false);

  // Identité : site user OU utilisateur Telegram Mini App
  const { user: tgUser, isTelegram } = getTelegramUser();
  const tgDisplayName = tgUser
    ? (tgUser.username
        ? tgUser.username
        : ([tgUser.first_name, tgUser.last_name].filter((v) => typeof v === "string" && v.trim().length > 0).join(" ").trim()))
    : "";
  const myNames: string[] = [];
  if (user?.username) myNames.push(user.username);
  if (tgDisplayName) myNames.push(tgDisplayName);
  const myClientId: string | null = user?.id ?? (tgUser ? `tg:${tgUser.id}` : null);
  const hasIdentity = myNames.length > 0 && !!myClientId;

  const fetchCount = useCallback(async () => {
    if (!hasIdentity) {
      setCount(0);
      return;
    }
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const tgInitData = isTelegram ? getTelegramInitData() : "";
      const body: Record<string, unknown> = { action: "get_messages", limit: 100 };
      if (token) body.session_token = token;
      else if (tgInitData) body.tg_init_data = tgInitData;
      else { setCount(0); return; }

      const { data } = await supabase.functions.invoke("group-chat", { body });
      if (!data?.success || !Array.isArray(data.messages)) return;
      const lastSeen = getLastSeen();
      const unread = (data.messages as ChatMessage[]).filter((m) => {
        const ts = new Date(m.created_at).getTime();
        if (ts <= lastSeen) return false;
        return isMentionOrReply(m, myNames, myClientId);
      });
      setCount(unread.length);
    } catch {
      /* ignore */
    } finally {
      fetchingRef.current = false;
    }
  }, [hasIdentity, isTelegram, myNames.join("|"), myClientId]);

  const onChatPage = location.pathname === "/chat";

  // While on /chat: continuously suppress badge and update lastSeen
  useEffect(() => {
    if (!onChatPage) return;
    setLastSeenNow();
    setCount(0);
    const interval = setInterval(() => {
      setLastSeenNow();
      setCount(0);
    }, 2000);
    const onHide = () => setLastSeenNow();
    window.addEventListener("beforeunload", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(interval);
      setLastSeenNow();
      window.removeEventListener("beforeunload", onHide);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [onChatPage]);

  // Initial + poll (skip when on chat page)
  useEffect(() => {
    if (!hasIdentity || onChatPage) {
      if (!hasIdentity) setCount(0);
      return;
    }
    fetchCount();
    const interval = setInterval(fetchCount, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [hasIdentity, fetchCount, onChatPage]);

  return count;
};
