import { useEffect, useState, useCallback } from "react";
import { ArrowLeft, Gift, Trophy, Settings, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";

interface LeaderboardEntry {
  is_me: boolean;
  username: string;
  avatar_url: string | null;
  count: number;
}

const AdminReferrals = ({ onBack }: { onBack: () => void }) => {
  const [loading, setLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  const fetchLeaderboard = useCallback(async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("user-referral", {
        body: { action: "leaderboard", session_token: token },
      });
      if (error) throw error;
      if (data?.success) setLeaderboard(data.leaderboard || []);
      else throw new Error(data?.error || "Erreur");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchLeaderboard(); }, [fetchLeaderboard]);

  return (
    <div className="px-4 py-6 pb-32 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={onBack} className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={20} />
        </button>
        <Gift className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Parrainages</h2>
        <button
          type="button"
          onClick={fetchLeaderboard}
          className="ml-auto p-1.5 rounded-md border border-border bg-secondary/40 text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Rafraîchir"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      <Tabs defaultValue="ranking" className="w-full">
        <TabsList className="w-full mb-4 overflow-hidden p-0 h-auto rounded-md flex border border-border divide-x divide-border">
          <TabsTrigger value="ranking" className="flex-1 text-xs gap-2 py-2.5 rounded-none data-[state=active]:shadow-none">
            <Trophy size={14} /> Classement
          </TabsTrigger>
          <TabsTrigger value="settings" className="flex-1 text-xs gap-2 py-2.5 rounded-none data-[state=active]:shadow-none">
            <Settings size={14} /> Paramètres
          </TabsTrigger>
        </TabsList>

        <TabsContent value="ranking" className="mt-0">
          {loading ? (
            <div className="text-center py-12 text-muted-foreground text-sm">Chargement…</div>
          ) : leaderboard.length === 0 ? (
            <div className="rounded-xl border border-border bg-card/40 p-6 text-sm text-center text-muted-foreground">
              Aucun parrainage enregistré pour l'instant.
            </div>
          ) : (
            <div className="rounded-2xl border border-primary/30 bg-card/60 backdrop-blur-md p-4 shadow-[0_0_30px_rgba(139,92,246,0.15)]">
              <div className="space-y-2">
                {leaderboard.map((entry, i) => {
                  const rankColors = ["text-yellow-400", "text-zinc-300", "text-amber-600"];
                  const rankClass = rankColors[i] || "text-muted-foreground";
                  const initials = entry.username.slice(0, 2).toUpperCase();
                  return (
                    <div
                      key={`${i}-${entry.username}`}
                      className="flex items-center gap-3 rounded-xl bg-background/40 border border-primary/10 px-3 py-2.5"
                    >
                      <span className={`w-6 text-center font-bold text-sm ${rankClass}`}>{i + 1}</span>
                      <div className="relative w-10 h-10 shrink-0">
                        {entry.avatar_url ? (
                          <img
                            src={entry.avatar_url}
                            alt={entry.username}
                            className="w-10 h-10 rounded-full object-cover border border-primary/30"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary/30 to-secondary/30 border border-primary/30 flex items-center justify-center text-xs font-bold text-foreground">
                            {initials}
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-foreground truncate">
                          {entry.username}
                          {entry.is_me && (
                            <span className="ml-2 text-[10px] uppercase text-primary">(moi)</span>
                          )}
                        </div>
                        <div className="text-[10px] uppercase tracking-wider font-bold text-primary">
                          Top parrain
                        </div>
                      </div>
                      <div className="flex flex-col items-end shrink-0">
                        <span className="text-lg font-bold text-foreground leading-none">{entry.count}</span>
                        <span className="text-[9px] uppercase tracking-wider text-muted-foreground mt-0.5">
                          parrains
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="settings" className="mt-0">
          <div className="rounded-xl border border-dashed border-border bg-card/30 p-8 text-sm text-center text-muted-foreground">
            Paramètres du système de parrainage à venir.
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default AdminReferrals;
