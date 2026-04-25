import { useEffect, useState, useCallback, useRef } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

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

const isMentionOrReply = (msg: ChatMessage, username: string, userId: string): boolean => {
  if (msg.user_id === userId) return false;
  // Reply to one of the user's messages
  if (msg.reply_to_username && msg.reply_to_username.toLowerCase() === username.toLowerCase()) {
    return true;
  }
  // Mention "@username" in content (text only)
  if (msg.message_type === "text" && msg.content) {
    const re = new RegExp(`(^|[^a-z0-9_])@${username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9_]|$)`, "i");
    if (re.test(msg.content)) return true;
  }
  return false;
};

export const useChatMentions = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [count, setCount] = useState(0);
  const fetchingRef = useRef(false);

  const fetchCount = useCallback(async () => {
    if (!user?.username || !user?.id) {
      setCount(0);
      return;
    }
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const token = localStorage.getItem("plugs_market_token");
      if (!token) return;
      const { data } = await supabase.functions.invoke("group-chat", {
        body: { action: "get_messages", session_token: token, limit: 100 },
      });
      if (!data?.success || !Array.isArray(data.messages)) return;
      const lastSeen = getLastSeen();
      const unread = (data.messages as ChatMessage[]).filter((m) => {
        const ts = new Date(m.created_at).getTime();
        if (ts <= lastSeen) return false;
        return isMentionOrReply(m, user.username, user.id);
      });
      setCount(unread.length);
    } catch {
      /* ignore */
    } finally {
      fetchingRef.current = false;
    }
  }, [user?.id, user?.username]);

  const onChatPage = location.pathname === "/chat";

  // While on /chat: continuously suppress badge and update lastSeen
  useEffect(() => {
    if (!onChatPage) return;
    setLastSeenNow();
    setCount(0);
    // Keep lastSeen fresh so any incoming message stays "seen"
    const interval = setInterval(() => {
      setLastSeenNow();
      setCount(0);
    }, 2000);
    // Also update on tab hide/close so reload doesn't re-show old notifs
    const onHide = () => setLastSeenNow();
    window.addEventListener("beforeunload", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(interval);
      // Final mark-as-seen when leaving /chat
      setLastSeenNow();
      window.removeEventListener("beforeunload", onHide);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [onChatPage]);

  // Initial + poll (skip when on chat page)
  useEffect(() => {
    if (!user?.id || onChatPage) {
      if (!user?.id) setCount(0);
      return;
    }
    fetchCount();
    const interval = setInterval(fetchCount, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [user?.id, fetchCount, onChatPage]);

  // Realtime: refetch on new messages (skip when on chat page)
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel("chat-mentions-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "group_messages" },
        () => {
          if (onChatPage) {
            setLastSeenNow();
            setCount(0);
            return;
          }
          fetchCount();
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, fetchCount, onChatPage]);

  return count;
};
