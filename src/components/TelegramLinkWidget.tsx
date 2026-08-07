import { useState } from "react";
import { Send, Link2, Unlink, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTelegram } from "@/hooks/useTelegram";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { invokeAuthLogin, uploadAvatarFile } from "@/lib/auth/auth-client";
import { toast } from "@/hooks/use-toast";

interface AppUserExt {
  telegram_id?: number | null;
}

const TelegramLinkWidget = () => {
  const { user } = useAuth() as any;
  const { user: tgUser, isTelegram, loading: tgLoading } = useTelegram();
  const [busy, setBusy] = useState(false);

  if (tgLoading || !isTelegram || !tgUser || !user) return null;

  const linkedId = (user as AppUserExt).telegram_id;
  const isLinkedToCurrent = !!linkedId && Number(linkedId) === Number(tgUser.id);
  const hasDifferentLink = !!linkedId && Number(linkedId) !== Number(tgUser.id);

  const callAction = async (action: "link_telegram" | "unlink_telegram") => {
    const token = localStorage.getItem("plugs_market_token");
    if (!token) return;
    setBusy(true);
    try {
      // SECURITY: send the signed Telegram WebApp initData so the server can
      // verify the telegram_id cryptographically. Never send a raw id only.
      const initData = (window as any)?.Telegram?.WebApp?.initData || "";
      const { data, error } = await invokeAuthLogin({
        body: {
          action,
          session_token: token,
          tg_init_data: action === "link_telegram" ? initData : undefined,
        },
      });
      if (error || !data?.success) {
        toast({ title: "Erreur", description: data?.error || "Action impossible", variant: "destructive" });
      } else {
        toast({
          title: action === "link_telegram" ? "Compte lié" : "Compte délié",
          description: action === "link_telegram" ? "Votre profil Telegram est maintenant associé." : "L'association a été retirée.",
        });
        // Refresh user from server
        try {
          const { data: prof } = await invokeAuthLogin({
            body: { action: "get_profile", session_token: token },
          });
          if (prof?.success && prof.user) {
            localStorage.setItem("plugs_market_user", JSON.stringify(prof.user));
            window.location.reload();
          }
        } catch {}
      }
    } catch {
      toast({ title: "Erreur", description: "Action impossible", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const tgDisplay = tgUser.username ? `@${tgUser.username}` : `${tgUser.first_name}${tgUser.last_name ? " " + tgUser.last_name : ""}`;

  return (
    <div className="p-4 rounded-2xl bg-card card-neon-border mb-6">
      <div className="flex items-center gap-3 mb-3">
        <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center">
          <Send className="text-primary" size={18} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-foreground font-semibold text-sm">Compte Telegram</p>
          <p className="text-xs text-muted-foreground truncate">
            {isLinkedToCurrent ? "Profil lié" : "Lier votre profil Telegram"}
          </p>
        </div>
        {isLinkedToCurrent && <Check className="text-green-400" size={18} />}
      </div>

      <div className="flex items-center gap-3 p-3 rounded-xl bg-background/40 mb-3">
        {tgUser.photo_url ? (
          <img src={tgUser.photo_url} alt="" className="w-9 h-9 rounded-full" />
        ) : (
          <div className="w-9 h-9 rounded-full bg-primary/30 flex items-center justify-center text-xs font-bold text-primary">
            {tgUser.first_name.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-sm text-foreground truncate">{tgDisplay}</p>
          <p className="text-[10px] text-muted-foreground">ID: {tgUser.id}</p>
        </div>
      </div>

      {hasDifferentLink && !isLinkedToCurrent ? (
        <p className="text-xs text-muted-foreground mb-2">
          Votre compte est actuellement lié à un autre Telegram (ID: {linkedId}). Cliquez ci-dessous pour le remplacer par ce profil.
        </p>
      ) : null}

      {isLinkedToCurrent ? (
        <Button
          variant="outline"
          size="sm"
          className="w-full gap-2"
          disabled={busy}
          onClick={() => callAction("unlink_telegram")}
        >
          <Unlink size={14} />
          Délier
        </Button>
      ) : (
        <Button
          size="sm"
          className="w-full gap-2"
          disabled={busy}
          onClick={() => callAction("link_telegram")}
        >
          <Link2 size={14} />
          {hasDifferentLink ? "Remplacer par ce profil" : "Lier ce profil Telegram"}
        </Button>
      )}
    </div>
  );
};

export default TelegramLinkWidget;
