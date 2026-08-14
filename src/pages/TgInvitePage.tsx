import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import { createTelegramInvitesAction } from "@/lib/telegram-admin/telegram-invite.functions";
import { isTelegramContext } from "@/lib/telegram";

import { Loader2 } from "lucide-react";

declare global {
  interface Window { Telegram?: any }
}

const TELEGRAM_SCRIPT_SRC = "https://telegram.org/js/telegram-web-app.js";
const SDK_LOAD_TIMEOUT_MS = 3500;
const INVITE_TIMEOUT_MS = 18000;

function getTelegramInitDataFallback(): string {
  const sources = [window.location.hash.replace(/^#/, ""), window.location.search.replace(/^\?/, "")];
  for (const source of sources) {
    if (!source) continue;
    const params = new URLSearchParams(source);
    const tgData = params.get("tgWebAppData") || params.get("initData");
    if (tgData) return tgData;
  }
  return "";
}

function loadTelegramSdk(): Promise<any> {
  return new Promise((resolve) => {
    // Hors contexte Telegram, ne jamais injecter le SDK (webview Lovable / navigateur).
    if (!isTelegramContext()) return resolve(window.Telegram?.WebApp || null);
    let settled = false;

    const finish = (value: any) => {
      if (settled) return;
      settled = true;
      resolve(value || window.Telegram?.WebApp || null);
    };
    if (window.Telegram?.WebApp) return finish(window.Telegram.WebApp);
    const timeout = window.setTimeout(() => finish(window.Telegram?.WebApp || null), SDK_LOAD_TIMEOUT_MS);
    const finishAndClear = (value: any) => { window.clearTimeout(timeout); finish(value); };
    const existing = document.querySelector(`script[src="${TELEGRAM_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => finishAndClear(window.Telegram?.WebApp), { once: true });
      existing.addEventListener("error", () => finishAndClear(null), { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = TELEGRAM_SCRIPT_SRC;
    s.async = true;
    s.onload = () => finishAndClear(window.Telegram?.WebApp);
    s.onerror = () => finishAndClear(null);
    document.head.appendChild(s);
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timeoutId: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error("timeout")), ms);
  });
  try { return await Promise.race([promise, timeout]); }
  finally { if (timeoutId) window.clearTimeout(timeoutId); }
}

type Invite = { chatId: number; title: string; ok: boolean; url?: string; error?: string };

async function requestInvites(body: { initData: string; buttonIndex: number; source: "welcome" | "subscription" }): Promise<{ data: any; error: Error | null }> {
  try {
    const data: any = await createTelegramInvitesAction({ data: body });
    return { data, error: data?.error ? new Error(data.error) : null };
  } catch (e: any) {
    return { data: null, error: new Error(e?.message || "invite_failed") };
  }
}

const TgInvitePage = () => {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [platform, setPlatform] = useState<string>("");
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setError(null);
    setInvites(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    // Block direct access: if no Telegram initData is present, user did not click the bot button
    const hasInitData = !!(
      window.Telegram?.WebApp?.initData ||
      getTelegramInitDataFallback()
    );
    if (!hasInitData) {
      navigate("/", { replace: true });
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const tg = await loadTelegramSdk();
        if (cancelled) return;
        try { tg?.ready?.(); } catch {}
        try { tg?.expand?.(); } catch {}

        const plat: string = (tg?.platform || "").toLowerCase();
        setPlatform(plat);
        const isAndroid = plat.includes("android");

        const initData: string = tg?.initData || getTelegramInitDataFallback();
        if (!initData) {
          setError("Telegram n'a pas transmis l'autorisation. Ferme puis rouvre le bouton depuis le bot.");
          return;
        }

        const qp = new URLSearchParams(window.location.search);
        const buttonIndex = Number(qp.get("b") ?? qp.get("s") ?? "-1");
        const source: "welcome" | "subscription" = qp.get("s") !== null ? "subscription" : "welcome";
        if (!Number.isFinite(buttonIndex) || buttonIndex < 0) {
          setError("Bouton d'invitation invalide.");
          return;
        }

        const { data, error: invokeError } = await withTimeout(
          requestInvites({ initData, buttonIndex, source }),
          INVITE_TIMEOUT_MS,
        );
        if (cancelled) return;

        if (invokeError || !Array.isArray(data?.invites)) {
          setError(data?.error || invokeError?.message || "Impossible de générer le lien d'invitation.");
          return;
        }
        const list: Invite[] = data.invites;
        setInvites(list);

        const okList = list.filter((i) => i.ok && i.url);

        // Android: ne tente pas l'auto-ouverture (peu fiable), montre les boutons manuels.
        if (isAndroid || okList.length !== 1) return;

        const link = okList[0].url!;
        if (tg?.openTelegramLink) {
          try { tg.openTelegramLink(link); } catch { /* fallback */ }
          try { tg?.close?.(); } catch {}
          return;
        }
        window.location.replace(link);
        try { tg?.close?.(); } catch {}
      } catch {
        if (!cancelled) setError("La préparation de l'invitation a expiré. Ferme puis rouvre le bouton Telegram.");
      }
    })();
    return () => { cancelled = true; };
  }, [attempt]);

  const openInvite = (link: string) => {
    const tg = window.Telegram?.WebApp;
    try {
      if (tg?.openTelegramLink) {
        tg.openTelegramLink(link);
        try { tg?.close?.(); } catch {}
        return;
      }
    } catch {}
    window.location.href = link;
    try { window.Telegram?.WebApp?.close?.(); } catch {}
  };

  const okInvites = invites?.filter((i) => i.ok && i.url) ?? [];
  const failed = invites?.filter((i) => !i.ok) ?? [];

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-10 text-center">
      <div className="space-y-4 max-w-md w-full">
        {error ? (
          <>
            <p className="text-sm text-destructive">{error}</p>
            <button
              onClick={retry}
              className="inline-flex items-center justify-center rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-lg active:scale-95 transition"
            >
              Réessayer
            </button>
          </>
        ) : invites ? (
          <>
            <p className="text-sm text-muted-foreground">
              {okInvites.length > 1
                ? "Vos invitations sont prêtes. Touchez un bouton pour rejoindre."
                : "Votre invitation est prête. Touchez le bouton pour rejoindre."}
            </p>
            <div className="flex flex-col gap-2">
              {okInvites.map((i) => (
                <button
                  key={i.chatId}
                  onClick={() => openInvite(i.url!)}
                  className="inline-flex items-center justify-center rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-lg active:scale-95 transition"
                >
                  Rejoindre {i.title}
                </button>
              ))}
            </div>
            {failed.length > 0 && (
              <div className="text-[11px] text-muted-foreground/80 pt-2">
                {failed.map((f) => (
                  <p key={f.chatId}>⚠️ {f.title || `#${f.chatId}`} — {f.error}</p>
                ))}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground/60">Lien valide 5 min · usage unique{platform ? ` · ${platform}` : ""}</p>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">Préparation de votre invitation…</p>
          </>
        )}
      </div>
    </div>
  );
};

export default TgInvitePage;
