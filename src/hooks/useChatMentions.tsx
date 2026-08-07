import { invokeGroupChat } from "@/lib/chat/group-chat-client";
import { useEffect, useState, useCallback, useRef } from "react";
import { useLocation } from "@/lib/router-compat";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { getTelegramUser, getTelegramInitData } from "@/lib/telegram";

const SEEN_IDS_KEY = "plugs_market_chat_mentions_seen";
const POLL_INTERVAL = 30_000;
const MAX_SEEN_IDS = 500;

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

const readSeenIds = (): Set<string> => {
  try {
    const raw = localStorage.getItem(SEEN_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch { return new Set(); }
};

const writeSeenIds = (ids: Set<string>) => {
  try {
    localStorage.setItem(SEEN_IDS_KEY, JSON.stringify([...ids].slice(-MAX_SEEN_IDS)));
  } catch { /* ignore quota */ }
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

  if (msg.reply_to_username && names.includes(normalize(msg.reply_to_username))) {
    return true;
  }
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
    if (!hasIdentity) { setCount(0); return; }
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const tgInitData = isTelegram ? getTelegramInitData() : "";
      const body: Record<string, unknown> = { action: "get_messages", limit: 100 };
      if (token) body.session_token = token;
      else if (tgInitData) body.tg_init_data = tgInitData;
      else { setCount(0); return; }

      const { data } = await invokeGroupChat({ body });
      if (!data?.success || !Array.isArray(data.messages)) return;
      const seen = readSeenIds();
      const unread = (data.messages as ChatMessage[]).filter((m) =>
        !seen.has(m.id) && isMentionOrReply(m, myNames, myClientId),
      );
      setCount(unread.length);
    } catch {
      /* ignore */
    } finally {
      fetchingRef.current = false;
    }
  }, [hasIdentity, isTelegram, myNames.join("|"), myClientId]);

  const onChatPage = location.pathname === "/chat";

  // On /chat: badge is zero (the chat page itself persists seen IDs).
  useEffect(() => {
    if (!onChatPage) return;
    setCount(0);
  }, [onChatPage]);

  // Listen for the seen-set updates dispatched by the chat page so the badge
  // drops immediately, without waiting for the next poll.
  useEffect(() => {
    const onSeenChanged = () => { if (!onChatPage) fetchCount(); };
    const onStorage = (e: StorageEvent) => { if (e.key === SEEN_IDS_KEY && !onChatPage) fetchCount(); };
    window.addEventListener("plugs_market_chat_mentions_seen_changed", onSeenChanged);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("plugs_market_chat_mentions_seen_changed", onSeenChanged);
      window.removeEventListener("storage", onStorage);
    };
  }, [fetchCount, onChatPage]);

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
