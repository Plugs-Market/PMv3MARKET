import { useEffect, useState, useCallback } from "react";
import {
  ArrowLeft,
  Gift,
  Trophy,
  Settings,
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  GripVertical,
  Users as UsersIcon,
  CircleDot,
  Zap,
  Flame,
  Sparkles,
  Star,
  Rocket,
  Diamond,
  Crown,
  PartyPopper,
  Award,
  Medal,
  Heart,
  Shield,
  Target,
  Bolt,
  Gem,
  Flag,
  Coins,
  Check,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useDragReorder } from "@/hooks/useDragReorder";

interface LeaderboardEntry {
  is_me: boolean;
  username: string;
  avatar_url: string | null;
  count: number;
}

interface ReferralTier {
  id: string;
  label: string;
  min_referrals: number;
  icon: string;
  sort_order: number;
  points_reward: number;
}

const ICON_LIBRARY: Record<string, React.ElementType> = {
  CircleDot, Zap, Flame, Sparkles, Star, Rocket, Diamond, Crown, Trophy,
  PartyPopper, Award, Medal, Heart, Shield, Target, Bolt, Gem, Flag, Coins, Gift,
};

const ICON_NAMES = Object.keys(ICON_LIBRARY);

function TierIcon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  const Cmp = ICON_LIBRARY[name] || Trophy;
  return <Cmp size={size} className={className} />;
}

const AdminReferrals = ({ onBack }: { onBack: () => void }) => {
  const token = typeof window !== "undefined" ? localStorage.getItem("plugs_market_token") : null;
  const [loading, setLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  // Tiers
  const [tiers, setTiers] = useState<ReferralTier[]>([]);
  const [loadingTiers, setLoadingTiers] = useState(false);
  const [editing, setEditing] = useState<ReferralTier | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formLabel, setFormLabel] = useState("");
  const [formMin, setFormMin] = useState<string>("0");
  const [formIcon, setFormIcon] = useState<string>("Trophy");
  const [formPoints, setFormPoints] = useState<string>("0");
  const [saving, setSaving] = useState(false);

  const fetchLeaderboard = useCallback(async () => {
    setLoading(true);
    try {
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
  }, [token]);

  const fetchTiers = useCallback(async () => {
    setLoadingTiers(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-referral-tiers", {
        body: { action: "list" },
      });
      if (error) throw error;
      if (data?.success) setTiers(data.tiers || []);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingTiers(false);
    }
  }, []);

  useEffect(() => {
    fetchLeaderboard();
    fetchTiers();
  }, [fetchLeaderboard, fetchTiers]);

  const openCreate = () => {
    setEditing(null);
    setFormLabel("");
    setFormMin("0");
    setFormIcon("Trophy");
    setFormPoints("0");
    setShowForm(true);
  };

  const openEdit = (t: ReferralTier) => {
    setEditing(t);
    setFormLabel(t.label);
    setFormMin(String(t.min_referrals));
    setFormIcon(t.icon);
    setFormPoints(String(t.points_reward ?? 0));
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!formLabel.trim()) {
      toast.error("Label requis");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        session_token: token,
        label: formLabel.trim(),
        min_referrals: Number(formMin) || 0,
        icon: formIcon,
        points_reward: Math.max(0, Number(formPoints) || 0),
      };
      const action = editing ? "update" : "create";
      const body = editing ? { ...payload, action, id: editing.id } : { ...payload, action };
      const { data, error } = await supabase.functions.invoke("admin-referral-tiers", { body });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || "Erreur");
      toast.success(editing ? "Palier modifié" : "Palier ajouté");
      setShowForm(false);
      fetchTiers();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (t: ReferralTier) => {
    if (!confirm(`Supprimer le palier "${t.label}" ?`)) return;
    try {
      const { data, error } = await supabase.functions.invoke("admin-referral-tiers", {
        body: { action: "delete", session_token: token, id: t.id },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || "Erreur");
      toast.success("Palier supprimé");
      fetchTiers();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const handleReorder = useCallback(async (reordered: ReferralTier[]) => {
    setTiers(reordered);
    const { data, error } = await supabase.functions.invoke("admin-referral-tiers", {
      body: { action: "reorder", session_token: token, items: reordered.map((t) => t.id) },
    });
    if (error || !data?.success) {
      toast.error("Réorganisation échouée");
      fetchTiers();
      throw new Error("reorder failed");
    }
  }, [token, fetchTiers]);

  const drag = useDragReorder<ReferralTier>(tiers, handleReorder);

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
          onClick={() => { fetchLeaderboard(); fetchTiers(); }}
          className="ml-auto p-1.5 rounded-md border border-border bg-secondary/40 text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Rafraîchir"
        >
          <RefreshCw size={16} className={loading || loadingTiers ? "animate-spin" : ""} />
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
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs text-muted-foreground">
              Glisser-déposer pour réordonner. Le 1er palier est le plus bas.
            </p>
            <Button size="sm" onClick={openCreate} className="gap-1.5">
              <Plus size={14} /> Ajouter
            </Button>
          </div>

          {loadingTiers ? (
            <div className="text-center py-8 text-muted-foreground text-sm">Chargement…</div>
          ) : tiers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card/30 p-8 text-sm text-center text-muted-foreground">
              Aucun palier. Ajoute ton premier palier pour démarrer.
            </div>
          ) : (
            <div ref={drag.listRef} className="space-y-2" onTouchMove={drag.onTouchMove} onTouchEnd={drag.onTouchEnd}>
              {drag.orderedItems.map((t, i) => (
                <div
                  key={t.id}
                  data-drag-item
                  draggable
                  onDragStart={() => drag.onDragStart(i)}
                  onDragOver={(e) => drag.onDragOver(e, i)}
                  onDrop={() => drag.onDrop(i)}
                  onDragEnd={drag.onDragEnd}
                  onTouchStart={(e) => drag.onTouchStart(e, i)}
                  className={`flex items-center gap-3 rounded-xl border bg-card/60 backdrop-blur-md px-3 py-2.5 transition-all ${
                    drag.dragIndex === i ? "opacity-50 scale-[0.98]" : ""
                  } ${drag.overIndex === i && drag.dragIndex !== i ? "border-primary/60 ring-2 ring-primary/30" : "border-primary/20"}`}
                >
                  <GripVertical size={16} className="text-muted-foreground/60 shrink-0 cursor-grab touch-none" />
                  <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                    <TierIcon name={t.icon} size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-foreground truncate">{t.label}</div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                      <span className="flex items-center gap-1"><UsersIcon size={11} /> {t.min_referrals} requis</span>
                      <span className="flex items-center gap-1 text-primary"><Coins size={11} /> +{t.points_reward ?? 0} pts</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEdit(t)}
                    className="p-1.5 rounded-md border border-border text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                    aria-label="Modifier"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(t)}
                    className="p-1.5 rounded-md border border-destructive/40 text-destructive hover:bg-destructive/10"
                    aria-label="Supprimer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Modifier le palier" : "Nouveau palier"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label htmlFor="tier-label" className="text-xs uppercase tracking-wider">Nom du palier</Label>
              <Input
                id="tier-label"
                value={formLabel}
                onChange={(e) => setFormLabel(e.target.value)}
                placeholder="ex: Palier 1, VIP, Légende…"
              />
            </div>
            <div>
              <Label htmlFor="tier-min" className="text-xs uppercase tracking-wider">Parrainages requis</Label>
              <Input
                id="tier-min"
                type="number"
                min={0}
                value={formMin}
                onChange={(e) => setFormMin(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="tier-points" className="text-xs uppercase tracking-wider">Points gagnés au palier</Label>
              <Input
                id="tier-points"
                type="number"
                min={0}
                value={formPoints}
                onChange={(e) => setFormPoints(e.target.value)}
                placeholder="0"
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                L'utilisateur débloque ces points dès qu'il atteint ce palier.
              </p>
            </div>
            <div>
              <Label className="text-xs uppercase tracking-wider">Icône</Label>
              <div className="mt-2 grid grid-cols-7 gap-2 max-h-48 overflow-y-auto p-2 rounded-lg border border-border bg-background/40">
                {ICON_NAMES.map((name) => {
                  const selected = formIcon === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setFormIcon(name)}
                      title={name}
                      className={`aspect-square rounded-md flex items-center justify-center transition-all ${
                        selected
                          ? "bg-primary/20 border-2 border-primary text-primary"
                          : "border border-border text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                      }`}
                    >
                      <TierIcon name={name} size={18} />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowForm(false)} disabled={saving}>
              <X size={14} className="mr-1" /> Annuler
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              <Check size={14} className="mr-1" /> {saving ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminReferrals;
