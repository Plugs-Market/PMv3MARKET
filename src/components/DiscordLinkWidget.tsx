import { useEffect, useState, useCallback } from "react";
import { discordVerifyInvoke } from "@/lib/discord-verify/discord-verify-client";
import { Button } from "@/components/ui/button";
import { Link2, Unlink, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type LinkedDiscord = {
  id: string;
  discord_id: string;
  discord_username: string | null;
  discord_global_name: string | null;
  avatar: string | null;
  last_verified_at: string | null;
};

const DiscordLinkWidget = () => {
  const token = typeof window !== "undefined" ? localStorage.getItem("plugs_market_token") : null;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState<LinkedDiscord | null>(null);
  const [hasVerifier, setHasVerifier] = useState(false);

  const refresh = useCallback(async () => {
    if (!token) { setLoading(false); return; }
    setLoading(true);
    try {
      const { data } = await discordVerifyInvoke( {
        body: { action: "get_link_status", session_token: token },
      });
      setLinked((data?.linked as LinkedDiscord | null) || null);
      setHasVerifier(!!data?.has_verifier);
    } finally { setLoading(false); }
  }, [token]);

  useEffect(() => {
    if (typeof window === "undefined") { refresh(); return; }
    const params = new URLSearchParams(window.location.search);
    const finalizeId = params.get("finalize_discord_link");
    // Clé de finalisation remise par le retour Discord (fragment, jamais envoyée au serveur web).
    const finalizeKey = (window.location.hash.match(/dlk=([a-f0-9]{64})/i) || [])[1] || "";
    const cleanUrl = () => {
      const u = new URL(window.location.href);
      u.searchParams.delete("finalize_discord_link");
      u.searchParams.delete("discord_linked");
      u.hash = "";
      window.history.replaceState({}, "", u.toString());
    };
    (async () => {
      if (finalizeId && token) {
        const { data } = await discordVerifyInvoke( {
          body: { action: "link_account_finalize", session_token: token, intent_id: finalizeId, finalize_key: finalizeKey },
        });
        if (data?.success) toast.success("Compte Discord lié avec succès");
        else toast.error(data?.error || "Liaison Discord impossible");
        cleanUrl();
      } else if (params.get("discord_linked") === "1") {
        toast.success("Compte Discord lié avec succès");
        cleanUrl();
      }
      refresh();
    })();
  }, [refresh, token]);


  const handleLink = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const { data } = await discordVerifyInvoke( {
        body: { action: "link_account_start", session_token: token },
      });
      if (data?.error || !data?.url) { toast.error(data?.error || "Erreur"); return; }
      window.location.href = data.url as string;
    } catch { toast.error("Erreur"); }
    finally { setBusy(false); }
  };

  const handleUnlink = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const { data } = await discordVerifyInvoke( {
        body: { action: "unlink_account", session_token: token },
      });
      if (data?.error) { toast.error(data.error); return; }
      toast.success("Compte Discord délié");
      setLinked(null);
    } finally { setBusy(false); }
  };

  const displayName = linked?.discord_global_name || linked?.discord_username || linked?.discord_id;

  if (loading) return null;
  if (!linked && !hasVerifier) return null;

  return (
    <div className="space-y-3 mt-6">
      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-1">Discord</h3>
      <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#5865F2]/20 flex items-center justify-center overflow-hidden">
            {linked?.avatar ? (
              <img src={linked.avatar} alt="" className="w-10 h-10 object-cover" />
            ) : (
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-[#5865F2]" fill="currentColor"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.873-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-foreground font-semibold text-sm">Lier un compte Discord</p>
            <p className="text-xs text-muted-foreground truncate">
              {loading ? "Chargement…" : linked
                ? `Lié à ${displayName}`
                : "Associez votre profil Discord pour le rôle et les avantages"}
            </p>
          </div>
        </div>

        {!loading && linked && (
          <div className="flex items-center gap-3 p-3 rounded-xl bg-background/40">
            {linked.avatar ? (
              <img src={linked.avatar} alt="" className="w-9 h-9 rounded-full" />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#5865F2]/30 flex items-center justify-center text-xs font-bold text-[#5865F2]">
                {(displayName || "?").slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm text-foreground truncate">{displayName}</p>
              <p className="text-[10px] text-muted-foreground font-mono">ID: {linked.discord_id}</p>
            </div>
          </div>
        )}

        {linked ? (
          <Button variant="outline" size="sm" className="w-full gap-2" disabled={busy} onClick={handleUnlink}>
            {busy ? <RefreshCw size={14} className="animate-spin" /> : <Unlink size={14} />}
            Délier le compte Discord
          </Button>
        ) : (
          <Button size="sm" className="w-full gap-2 bg-[#5865F2] hover:bg-[#4752c4] text-white" disabled={busy || loading} onClick={handleLink}>
            {busy ? <RefreshCw size={14} className="animate-spin" /> : <Link2 size={14} />}
            Lier mon compte Discord
          </Button>
        )}
      </div>
    </div>
  );
};

export default DiscordLinkWidget;
