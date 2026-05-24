import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Users2, Shield, Loader2, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { getTelegramInitData, loadTelegramScript } from "@/lib/telegram";

interface Member {
  id: string;
  username: string;
  avatar_url: string | null;
  last_seen_at: string;
  message_count: number;
  source: "app" | "telegram";
}

const formatRelative = (iso: string) => {
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const days = Math.floor(h / 24);
  if (days < 7) return `il y a ${days} j`;
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
};

const ChatMembersPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadTelegramScript();
      const token = localStorage.getItem("plugs_market_token");
      const initData = getTelegramInitData();
      const body: Record<string, unknown> = { action: "get_members" };
      if (token) body.session_token = token;
      if (initData) body.tg_init_data = initData;
      try {
        const { data, error } = await supabase.functions.invoke("group-chat", { body });
        if (cancelled) return;
        if (error || !data?.success) {
          setError(data?.error || "Erreur de chargement");
        } else {
          setMembers(data.members || []);
        }
      } catch {
        if (!cancelled) setError("Erreur réseau");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="fixed inset-0 flex flex-col bg-background overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3 bg-card/80 backdrop-blur-xl border-b border-border/50 z-10">
        <Button variant="ghost" size="icon" onClick={() => navigate("/chat")} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-lg font-bold neon-text truncate">Membres du tchat</h1>
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <Users2 size={10} className="text-primary" />
            {loading ? "Chargement…" : `${members.length} membre${members.length > 1 ? "s" : ""} actif${members.length > 1 ? "s" : ""}`}
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto w-full max-w-2xl">
          {loading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="animate-spin text-primary" size={32} />
            </div>
          ) : error ? (
            <div className="text-center py-20 text-destructive">
              <Shield size={48} className="mx-auto mb-4 opacity-60" />
              <p>{error}</p>
            </div>
          ) : members.length === 0 ? (
            <div className="text-center py-20 text-muted-foreground">
              <Users2 size={48} className="mx-auto mb-4 text-primary/40" />
              <p className="font-display text-lg">Aucun membre actif</p>
              <p className="text-sm mt-1">Personne n'a encore discuté dans le tchat.</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {members.map((m) => {
                // Nettoyage affichage: pas de @, pas de "tgXXXX" (ancien fallback exposant l'ID Telegram)
                const cleanName = m.username
                  .replace(/^@/, "")
                  .replace(/^tg\d+$/i, "Utilisateur Telegram")
                  .trim() || "Utilisateur Telegram";
                const isMe = !!user?.username && cleanName.toLowerCase() === user.username.toLowerCase();
                return (
                  <li
                    key={m.id}
                    className="flex items-center gap-3 p-3 rounded-2xl bg-card/60 border border-border/40 backdrop-blur-sm"
                  >
                    <div className="h-11 w-11 rounded-full bg-primary/20 flex items-center justify-center overflow-hidden shrink-0 border border-primary/30">
                      {m.avatar_url ? (
                        <img src={m.avatar_url} alt={cleanName} className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <span className="text-base font-bold text-primary">
                          {cleanName.charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-foreground truncate">
                          {cleanName}
                          {isMe && <span className="ml-1 text-xs text-primary">(vous)</span>}
                        </p>

                        {m.source === "telegram" && (
                          <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-bold uppercase">TG</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Vu {formatRelative(m.last_seen_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground shrink-0">
                      <MessageSquare size={12} />
                      <span>{m.message_count}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default ChatMembersPage;
