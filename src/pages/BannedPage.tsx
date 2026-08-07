import { useEffect, useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import { Ban, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { loadTelegramScript } from "@/lib/telegram";

const BAN_KEY = "plugs_market_ban";
const VISITOR_ID_KEY = "plugs_visitor_id";

type StoredBan = {
  scope?: string | null;
  reason?: string | null;
  until?: string | null;
};

function formatRemaining(untilIso: string | null | undefined): string {
  if (!untilIso) return "Bannissement définitif";
  const until = new Date(untilIso).getTime();
  const diff = until - Date.now();
  if (diff <= 0) return "Bannissement expiré";
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  if (days > 0) return `${days}j ${hours}h restants`;
  if (hours > 0) return `${hours}h ${mins}min restants`;
  return `${mins} min restants`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return "Aucune date de fin";
  try {
    return new Date(iso).toLocaleString("fr-FR", {
      day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch { return iso; }
}

function scopeLabel(scope?: string | null): string {
  switch (scope) {
    case "user": return "Compte utilisateur";
    case "telegram": return "Compte Telegram";
    case "visitor": return "Adresse IP / Appareil";
    default: return "Accès";
  }
}

const BannedPage = () => {
  const navigate = useNavigate();
  const [ban, setBan] = useState<StoredBan | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(BAN_KEY);
      if (raw) setBan(JSON.parse(raw));
    } catch {}

    // Re-verify with server: if no longer banned, clear cache and redirect home
    (async () => {
      try {
        await loadTelegramScript();
        const token = localStorage.getItem("plugs_market_token");
        const tg = (window as any)?.Telegram?.WebApp;
        try { tg?.ready?.(); } catch {}
        const tgUser = tg?.initDataUnsafe?.user;
        const tgChatId: number | undefined = tgUser?.id;
        const initData: string | undefined = tg?.initData || undefined;
        let visitorId = "";
        try { visitorId = localStorage.getItem(VISITOR_ID_KEY) || ""; } catch {}

        const res = await fetch("/api/public/track-ip", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            session_token: token || undefined,
            telegram_chat_id: tgChatId || undefined,
            telegram_init_data: initData || undefined,
            telegram_user: tgUser || undefined,
            visitor_id: visitorId || undefined,
            path: "/banned",
          }),
        });
        const data = await res.json().catch(() => null);
        if (data && !data.banned) {
          try { localStorage.removeItem(BAN_KEY); } catch {}
          navigate("/", { replace: true });
        } else if (data?.ban) {
          try { localStorage.setItem(BAN_KEY, JSON.stringify(data.ban)); } catch {}
          setBan(data.ban);
        }
      } catch {}
    })();
  }, [navigate]);


  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12 bg-background">
      <div className="w-full max-w-md rounded-3xl border border-destructive/40 bg-card/80 backdrop-blur-xl p-8 shadow-2xl shadow-destructive/20">
        <div className="flex flex-col items-center text-center gap-4">
          <div className="w-20 h-20 rounded-full bg-destructive/15 flex items-center justify-center ring-2 ring-destructive/40">
            <Ban className="w-10 h-10 text-destructive" strokeWidth={2.5} />
          </div>
          <h1 className="text-3xl font-display font-bold text-destructive tracking-wide">
            ACCÈS REFUSÉ
          </h1>
          <p className="text-muted-foreground text-sm">
            Vous avez été banni de la plateforme.
          </p>
        </div>

        <div className="mt-8 space-y-4">
          <div className="rounded-xl border border-border/60 bg-background/60 p-4">
            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1">
              Type de bannissement
            </div>
            <div className="text-foreground font-semibold">{scopeLabel(ban?.scope)}</div>
          </div>

          <div className="rounded-xl border border-border/60 bg-background/60 p-4">
            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1">
              Raison
            </div>
            <div className="text-foreground whitespace-pre-wrap break-words">
              {ban?.reason?.trim() ? ban.reason : "Aucune raison spécifiée"}
            </div>
          </div>

          <div className="rounded-xl border border-border/60 bg-background/60 p-4">
            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-2">
              <Clock className="w-3.5 h-3.5" /> Durée
            </div>
            <div className="text-foreground font-semibold">{formatRemaining(ban?.until)}</div>
            <div className="text-xs text-muted-foreground mt-1">
              {ban?.until ? `Jusqu'au ${formatDate(ban.until)}` : "Aucune date de levée prévue"}
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Si vous pensez qu'il s'agit d'une erreur, contactez un administrateur.
        </p>
      </div>
    </main>
  );
};

export default BannedPage;
