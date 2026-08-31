import { useState } from "react";
import { Loader2, Lock, ShieldCheck } from "lucide-react";
import { useTelegramGate, type GateMissingTarget } from "@/hooks/useTelegramGate";

function TargetRow({
  target,
  onJoin,
  joinLabel,
}: {
  target: GateMissingTarget;
  onJoin: (t: GateMissingTarget) => void;
  joinLabel: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/60 px-4 py-3 backdrop-blur">
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
        {target.button_label || target.title}
      </span>
      <button
        type="button"
        onClick={() => onJoin(target)}
        className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
      >
        {joinLabel}
      </button>
    </div>
  );
}

export default function TelegramSubscriptionGate({ children }: { children: React.ReactNode }) {
  const { ready, blocked, banned, missing, texts, checking, lastError, recheck, requestInvite } = useTelegramGate();
  const [pending, setPending] = useState<number | null>(null);

  if (!ready || !blocked) return <>{children}</>;

  const openLink = (url: string) => {
    const tg = (window as any)?.Telegram?.WebApp;
    if (tg?.openTelegramLink && /^https:\/\/t\.me\//i.test(url)) tg.openTelegramLink(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleJoin = async (t: GateMissingTarget) => {
    if (t.kind === "bot") {
      if (t.url) openLink(t.url);
      return;
    }
    if (!t.chat_id) return;
    setPending(t.chat_id);
    const link = await requestInvite(t.chat_id);
    setPending(null);
    if (link) openLink(link);
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center overflow-y-auto bg-background/95 px-5 py-10 backdrop-blur-xl">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border/60 bg-card/70 p-6 shadow-2xl">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="rounded-full bg-primary/15 p-3 text-primary">
            {banned ? <Lock className="h-7 w-7" /> : <ShieldCheck className="h-7 w-7" />}
          </div>
          <h1 className="font-display text-xl font-bold text-foreground">
            {banned ? "Accès refusé" : "Accès réservé aux membres"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {banned
              ? "Votre accès a été suspendu par un administrateur."
              : texts?.invite_text ||
                "Pour continuer, rejoignez les salons requis puis vérifiez votre abonnement."}
          </p>
        </div>

        {!banned && texts?.image_url ? (
          <img
            src={texts.image_url}
            alt=""
            loading="lazy"
            className="h-32 w-full rounded-xl object-cover"
          />
        ) : null}

        {!banned && (
          <>
            <div className="space-y-2">
              {missing.map((t, i) => (
                <div key={`${t.kind}-${t.chat_id ?? t.bot_kind ?? i}`} className="relative">
                  <TargetRow target={t} onJoin={handleJoin} joinLabel={texts?.join_button || "Rejoindre"} />
                  {pending === t.chat_id ? (
                    <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary" />
                  ) : null}
                </div>
              ))}
            </div>

            {lastError ? <p className="text-center text-xs text-destructive">{lastError}</p> : null}

            <button
              type="button"
              onClick={() => void recheck()}
              disabled={checking}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
            >
              {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {texts?.verify_button || "✅ Vérifier l'abonnement"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
