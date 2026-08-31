import { useCallback, useEffect, useState } from "react";
import { isTelegramContext, getTelegramInitData, loadTelegramScript } from "@/lib/telegram";
import { telegramGateAction } from "@/lib/telegram-gate/telegram-gate.functions";

export interface GateMissingTarget {
  kind: "chat" | "bot";
  chat_id?: number;
  bot_kind?: "main" | "backup";
  title: string;
  url?: string;
  button_label?: string;
}

export interface GateTexts {
  invite_text: string;
  join_button: string;
  verify_button: string;
  failed_message: string;
  success_message: string;
  image_url: string | null;
}

export interface TelegramGateState {
  ready: boolean;
  blocked: boolean;
  banned: boolean;
  missing: GateMissingTarget[];
  texts: GateTexts | null;
  checking: boolean;
  lastError: string | null;
  recheck: () => Promise<void>;
  requestInvite: (chatId: number) => Promise<string | null>;
}

export function useTelegramGate(): TelegramGateState {
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [banned, setBanned] = useState(false);
  const [missing, setMissing] = useState<GateMissingTarget[]>([]);
  const [texts, setTexts] = useState<GateTexts | null>(null);
  const [checking, setChecking] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  const runCheck = useCallback(async () => {
    const initData = getTelegramInitData();
    if (!initData) {
      setReady(true);
      return;
    }
    setChecking(true);
    try {
      const res: any = await telegramGateAction({ data: { action: "check", initData } });
      if (res?.banned) {
        setBanned(true);
        setBlocked(true);
      } else if (res?.gating_enabled && res?.allowed === false) {
        setBlocked(true);
        setMissing(Array.isArray(res.missing) ? res.missing : []);
        setLastError(res?.texts?.failed_message ?? null);
      } else {
        setBlocked(false);
        setMissing([]);
      }
      if (res?.texts) setTexts(res.texts as GateTexts);
    } catch (e) {
      console.warn("[telegram-gate] check failed", e);
    } finally {
      setChecking(false);
      setReady(true);
    }
  }, []);

  useEffect(() => {
    if (!isTelegramContext()) {
      setReady(true);
      return;
    }
    let cancelled = false;
    void loadTelegramScript().then(() => {
      if (!cancelled) void runCheck();
    });
    return () => {
      cancelled = true;
    };
  }, [runCheck]);

  const recheck = useCallback(async () => {
    setLastError(null);
    await runCheck();
  }, [runCheck]);

  const requestInvite = useCallback(async (chatId: number) => {
    const initData = getTelegramInitData();
    if (!initData) return null;
    try {
      const res: any = await telegramGateAction({ data: { action: "invite", initData, chatId } });
      if (res?.invite_link) return String(res.invite_link);
      setLastError(String(res?.error || "Lien d'invitation indisponible."));
      return null;
    } catch {
      setLastError("Lien d'invitation indisponible.");
      return null;
    }
  }, []);

  return { ready, blocked, banned, missing, texts, checking, lastError, recheck, requestInvite };
}
