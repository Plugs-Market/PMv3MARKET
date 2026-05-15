import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Dices, RefreshCw, Save, Plus, Trash2, TrendingUp, TrendingDown, Wallet, Users as UsersIcon, RotateCcw, Eye, ArrowDownToLine, ArrowUpFromLine, Coins, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Pack { plays: number; price_eur: number }
interface CasinoConfig {
  tokens_per_eur: number;
  min_convert_tokens: number;
  daily_bonus_winnings: number;
  max_plays_per_day: number;
  payouts_3: Record<string, number>;
  payouts_2: Record<string, number>;
  play_packs: Record<string, Pack>;
}
interface Pool {
  total_revenue_tokens: number;
  total_distributed_tokens: number;
  payout_ratio: number;
}
interface Stats {
  total_users: number;
  total_spins: number;
  recent_won_tokens: number;
}

const SYMBOLS = ["🍒", "🍋", "🍇", "🔔", "⭐", "💎", "7️⃣"];

const AdminCasino = ({ onBack }: { onBack: () => void }) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cfg, setCfg] = useState<CasinoConfig | null>(null);
  const [pool, setPool] = useState<Pool | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [ratio, setRatio] = useState(0.5);
  const [usersOpen, setUsersOpen] = useState(false);
  const [usersTab, setUsersTab] = useState<"all" | "spenders" | "withdrawers">("all");
  const [usersList, setUsersList] = useState<any[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersTotals, setUsersTotals] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [selectedUser, setSelectedUser] = useState<any | null>(null);

  const loadUsers = async (force = false) => {
    if (usersList.length > 0 && !force) return;
    setUsersLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-casino", {
        body: { action: "list_users", session_token: sessionToken },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur");
      setUsersList(data.users || []);
      setUsersTotals(data.totals || null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUsersLoading(false);
    }
  };

  const openUsersDialog = (tab: "all" | "spenders" | "withdrawers") => {
    setUsersTab(tab);
    setUsersOpen(true);
    loadUsers();
  };

  const filteredUsers = useMemo(() => {
    let list = usersList;
    const spent = (u: any) => u.eur_spent + (u.eur_spent_estimated || 0);
    const withdrawn = (u: any) => u.eur_withdrawn + (u.eur_withdrawn_estimated || 0);
    if (usersTab === "spenders") list = list.filter((u) => spent(u) > 0);
    if (usersTab === "withdrawers") list = list.filter((u) => withdrawn(u) > 0);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((u) => u.username.toLowerCase().includes(q));
    }
    if (usersTab === "withdrawers") return [...list].sort((a, b) => withdrawn(b) - withdrawn(a));
    if (usersTab === "spenders") return [...list].sort((a, b) => spent(b) - spent(a));
    return [...list].sort((a, b) => b.spins_count - a.spins_count);
  }, [usersList, usersTab, search]);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-casino", {
        body: { action: "get_admin_state", session_token: sessionToken },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur");
      setCfg(data.config);
      setPool(data.pool);
      setStats(data.stats);
      setRatio(Number(data.pool?.payout_ratio ?? 0.5));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAll(); }, []);

  const saveConfig = async () => {
    if (!cfg) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-casino", {
        body: { action: "update_config", session_token: sessionToken, config: cfg },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur");
      toast.success("Configuration enregistrée");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const saveRatio = async () => {
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-casino", {
        body: { action: "update_payout_ratio", session_token: sessionToken, payout_ratio: ratio },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur");
      toast.success("Taux mis à jour");
      fetchAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const resetPool = async () => {
    if (!confirm("Réinitialiser la caisse globale (revenus + redistribués) à zéro ?")) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-casino", {
        body: { action: "reset_pool", session_token: sessionToken },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur");
      toast.success("Caisse réinitialisée");
      fetchAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const updatePayout = (tier: "payouts_3" | "payouts_2", sym: string, value: string) => {
    if (!cfg) return;
    setCfg({ ...cfg, [tier]: { ...cfg[tier], [sym]: Math.max(0, Math.floor(Number(value) || 0)) } });
  };

  const updatePack = (key: string, field: "plays" | "price_eur", value: string) => {
    if (!cfg) return;
    const p = { ...cfg.play_packs[key] };
    p[field] = field === "plays" ? Math.max(1, Math.floor(Number(value) || 0)) : Math.max(0.01, Number(value) || 0);
    setCfg({ ...cfg, play_packs: { ...cfg.play_packs, [key]: p } });
  };

  const removePack = (key: string) => {
    if (!cfg) return;
    const next = { ...cfg.play_packs };
    delete next[key];
    setCfg({ ...cfg, play_packs: next });
  };

  const addPack = () => {
    if (!cfg) return;
    let i = 1;
    while (cfg.play_packs[`pack_new_${i}`]) i++;
    setCfg({ ...cfg, play_packs: { ...cfg.play_packs, [`pack_new_${i}`]: { plays: 10, price_eur: 5 } } });
  };

  const allowed = pool
    ? Math.max(0, Math.floor(Number(pool.total_revenue_tokens) * Number(pool.payout_ratio)) - Number(pool.total_distributed_tokens))
    : 0;

  return (
    <div className="px-4 py-6 pb-32 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Dices className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Casino</h2>
        <Button variant="ghost" size="icon" onClick={fetchAll} className="ml-auto shrink-0" disabled={loading}>
          <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
        </Button>
      </div>

      {loading || !cfg || !pool ? (
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      ) : (
        <div className="space-y-5">
          {/* STATS */}
          <Card className="p-4 card-neon-border bg-card/60">
            <h3 className="text-sm font-display font-bold text-primary mb-3 flex items-center gap-2">
              <TrendingUp size={16} /> Caisse globale
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <Stat label="Revenus encaissés" value={`${pool.total_revenue_tokens.toLocaleString()} jetons`} icon={<Wallet size={14} className="text-emerald-400" />} />
              <Stat label="Redistribué" value={`${pool.total_distributed_tokens.toLocaleString()} jetons`} icon={<TrendingDown size={14} className="text-amber-400" />} />
              <Stat label="Solde redistribuable" value={`${allowed.toLocaleString()} jetons`} highlight />
              <Stat label="Taux de redistribution" value={`${(Number(pool.payout_ratio) * 100).toFixed(0)} %`} />
            </div>
            <div className="mt-4 pt-4 border-t border-border space-y-3">
              <label className="text-xs font-medium text-foreground flex items-center justify-between">
                <span>Pourcentage redistribué</span>
                <span className="text-primary font-bold">{(ratio * 100).toFixed(0)} %</span>
              </label>
              <Slider value={[ratio * 100]} min={0} max={100} step={1} onValueChange={(v) => setRatio(v[0] / 100)} />
              <div className="flex gap-2">
                <Button size="sm" className="flex-1 gap-2" onClick={saveRatio} disabled={saving || ratio === Number(pool.payout_ratio)}>
                  <Save size={14} /> Appliquer le taux
                </Button>
                <Button size="sm" variant="outline" className="gap-2" onClick={resetPool} disabled={saving}>
                  <RotateCcw size={14} /> Reset caisse
                </Button>
              </div>
            </div>
          </Card>

          {/* GLOBAL STATS */}
          {stats && (
            <Card className="p-4 card-neon-border bg-card/60">
              <h3 className="text-sm font-display font-bold text-primary mb-3 flex items-center gap-2">
                <UsersIcon size={16} /> Activité joueurs
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <ClickStat label="Joueurs" value={stats.total_users.toString()} icon={<UsersIcon size={14} />} onClick={() => openUsersDialog("all")} />
                <ClickStat label="Acheteurs" value={(usersTotals?.purchases_count ?? "—").toString()} icon={<ArrowDownToLine size={14} className="text-emerald-400" />} onClick={() => openUsersDialog("spenders")} sub={usersTotals ? `${usersTotals.eur_spent.toFixed(2)} €` : undefined} />
                <ClickStat label="Retraits" value={(usersTotals?.conversions_count ?? "—").toString()} icon={<ArrowUpFromLine size={14} className="text-amber-400" />} onClick={() => openUsersDialog("withdrawers")} sub={usersTotals ? `${usersTotals.eur_withdrawn.toFixed(2)} €` : undefined} />
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
                <Stat label="Spins totaux" value={stats.total_spins.toLocaleString()} />
                <Stat label="Gains récents" value={`${stats.recent_won_tokens.toLocaleString()} jetons`} />
              </div>
              <Button variant="outline" size="sm" className="w-full mt-3 gap-2 h-8 text-xs" onClick={() => openUsersDialog("all")}>
                <Eye size={12} /> Voir tous les joueurs
              </Button>
            </Card>
          )}

          {/* GENERAL CONFIG */}
          <Card className="p-4 card-neon-border bg-card/60 space-y-3">
            <h3 className="text-sm font-display font-bold text-primary mb-1">Paramètres généraux</h3>
            <Field label="Jetons par 1 €" value={cfg.tokens_per_eur} onChange={(v) => setCfg({ ...cfg, tokens_per_eur: Math.max(1, Math.floor(Number(v) || 0)) })} suffix="jetons" />
            <Field label="Minimum retrait (jetons)" value={cfg.min_convert_tokens} onChange={(v) => setCfg({ ...cfg, min_convert_tokens: Math.max(1, Math.floor(Number(v) || 0)) })} suffix={`= ${(cfg.min_convert_tokens / cfg.tokens_per_eur).toFixed(2)} €`} />
            <Field label="Bonus quotidien" value={cfg.daily_bonus_winnings} onChange={(v) => setCfg({ ...cfg, daily_bonus_winnings: Math.max(0, Math.floor(Number(v) || 0)) })} suffix="jetons / jour" />
            <Field label="Parties gratuites / jour" value={cfg.max_plays_per_day} onChange={(v) => setCfg({ ...cfg, max_plays_per_day: Math.max(0, Math.floor(Number(v) || 0)) })} suffix="parties" />
          </Card>

          {/* PAYOUTS 3 */}
          <Card className="p-4 card-neon-border bg-card/60">
            <h3 className="text-sm font-display font-bold text-primary mb-3">Gains 3 symboles identiques</h3>
            <div className="grid grid-cols-2 gap-2">
              {SYMBOLS.map((s) => (
                <PayoutInput key={`p3-${s}`} symbol={s} value={cfg.payouts_3[s] ?? 0} onChange={(v) => updatePayout("payouts_3", s, v)} />
              ))}
            </div>
          </Card>

          {/* PAYOUTS 2 */}
          <Card className="p-4 card-neon-border bg-card/60">
            <h3 className="text-sm font-display font-bold text-primary mb-3">Gains 2 symboles identiques</h3>
            <div className="grid grid-cols-2 gap-2">
              {SYMBOLS.map((s) => (
                <PayoutInput key={`p2-${s}`} symbol={s} value={cfg.payouts_2[s] ?? 0} onChange={(v) => updatePayout("payouts_2", s, v)} />
              ))}
            </div>
          </Card>

          {/* PACKS */}
          <Card className="p-4 card-neon-border bg-card/60">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-display font-bold text-primary">Packs d'achat de parties</h3>
              <Button size="sm" variant="outline" className="gap-1.5 h-8 text-xs" onClick={addPack}>
                <Plus size={12} /> Ajouter
              </Button>
            </div>
            <div className="space-y-2">
              {Object.entries(cfg.play_packs).map(([key, p]) => (
                <div key={key} className="flex items-center gap-2 p-2 rounded-lg bg-background/40 border border-border/50">
                  <div className="flex-1 grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-muted-foreground">Parties</label>
                      <Input type="number" className="h-8 text-xs" value={p.plays} onChange={(e) => updatePack(key, "plays", e.target.value)} />
                    </div>
                    <div>
                      <label className="text-[10px] text-muted-foreground">Prix (€)</label>
                      <Input type="number" step="0.01" className="h-8 text-xs" value={p.price_eur} onChange={(e) => updatePack(key, "price_eur", e.target.value)} />
                    </div>
                  </div>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive shrink-0" onClick={() => removePack(key)}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
              {Object.keys(cfg.play_packs).length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-3">Aucun pack défini</p>
              )}
            </div>
          </Card>

          <Button className="w-full gap-2 h-12" onClick={saveConfig} disabled={saving}>
            <Save size={16} /> {saving ? "Enregistrement..." : "Enregistrer la configuration"}
          </Button>
        </div>
      )}

      {/* USERS DIALOG */}
      <Dialog open={usersOpen} onOpenChange={setUsersOpen}>
        <DialogContent className="max-w-lg p-0 max-h-[85vh] flex flex-col">
          <DialogHeader className="p-4 pb-2 shrink-0">
            <DialogTitle className="flex items-center gap-2 text-base">
              <UsersIcon size={18} className="text-primary" />
              Joueurs casino
            </DialogTitle>
          </DialogHeader>
          <div className="px-4 pb-2 shrink-0 space-y-2">
            <div className="grid grid-cols-3 gap-1 p-1 bg-muted/40 rounded-lg">
              {(["all", "spenders", "withdrawers"] as const).map((t) => (
                <button key={t} onClick={() => setUsersTab(t)}
                  className={`text-[11px] font-medium py-1.5 rounded-md transition-colors ${usersTab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                  {t === "all" ? "Tous" : t === "spenders" ? "Acheteurs" : "Retraits"}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un joueur..." className="h-8 text-xs pl-8" />
            </div>
            {usersTotals && (
              <div className="text-[10px] text-muted-foreground flex justify-between px-1">
                <span>{filteredUsers.length} joueur(s)</span>
                <span className="text-primary">
                  {usersTab === "withdrawers"
                    ? `Total retiré: ${usersTotals.eur_withdrawn.toFixed(2)} €`
                    : `Total dépensé: ${usersTotals.eur_spent.toFixed(2)} €`}
                </span>
              </div>
            )}
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-4 min-h-0">
            {usersLoading ? (
              <p className="text-center text-xs text-muted-foreground py-8">Chargement...</p>
            ) : filteredUsers.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground py-8">Aucun joueur</p>
            ) : (
              <div className="space-y-1.5">
                {filteredUsers.map((u) => {
                  const spent = u.eur_spent + (u.eur_spent_estimated || 0);
                  const withdrawn = u.eur_withdrawn + (u.eur_withdrawn_estimated || 0);
                  return (
                    <button key={u.user_id} onClick={() => setSelectedUser(u)}
                      className="w-full text-left p-2.5 rounded-lg bg-background/40 border border-border/50 hover:border-primary/50 transition-colors">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-sm font-semibold truncate">{u.username}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary shrink-0">{u.grade}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                        <div className="flex items-center gap-1">
                          <ArrowDownToLine size={10} className="text-emerald-400" />
                          <span className="text-muted-foreground">Dép:</span>
                          <span className="font-medium tabular-nums">{spent.toFixed(2)}€{u.eur_spent_estimated > 0 && <span className="text-amber-400">*</span>}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <ArrowUpFromLine size={10} className="text-amber-400" />
                          <span className="text-muted-foreground">Ret:</span>
                          <span className="font-medium tabular-nums">{withdrawn.toFixed(2)}€{u.eur_withdrawn_estimated > 0 && <span className="text-amber-400">*</span>}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Dices size={10} className="text-primary" />
                          <span className="text-muted-foreground">Spins:</span>
                          <span className="font-medium tabular-nums">{u.spins_count}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
                <p className="text-[10px] text-muted-foreground text-center pt-2">
                  <span className="text-amber-400">*</span> estimation pour les achats/retraits antérieurs au journal détaillé
                </p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* USER DETAIL DIALOG */}
      <Dialog open={!!selectedUser} onOpenChange={(o) => !o && setSelectedUser(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <UsersIcon size={18} className="text-primary" />
              {selectedUser?.username}
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary">{selectedUser?.grade}</span>
            </DialogTitle>
          </DialogHeader>
          {selectedUser && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <Stat label="Solde €" value={`${selectedUser.balance_eur.toFixed(2)} €`} icon={<Wallet size={12} />} />
                <Stat label="Crédits actuels" value={selectedUser.credits.toLocaleString()} icon={<Coins size={12} />} />
                <Stat label="Jetons gagnés (en cours)" value={selectedUser.winnings.toLocaleString()} highlight />
                <Stat label="Parties aujourd'hui" value={selectedUser.plays_today.toString()} />
              </div>
              <div className="border-t border-border pt-3">
                <h4 className="text-[11px] font-bold text-emerald-400 mb-2 flex items-center gap-1">
                  <ArrowDownToLine size={12} /> Achats de parties
                </h4>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <Stat label="Achats loggés" value={selectedUser.purchases_count.toString()} />
                  <Stat label="€ dépensés" value={`${(selectedUser.eur_spent + (selectedUser.eur_spent_estimated || 0)).toFixed(2)} €`} highlight />
                  <Stat label="Parties achetées" value={selectedUser.plays_bought.toString()} />
                </div>
                {selectedUser.eur_spent_estimated > 0 && (
                  <p className="text-[10px] text-amber-400 mt-1.5">
                    Inclut ~{selectedUser.eur_spent_estimated.toFixed(2)} € estimés (achats antérieurs au journal détaillé)
                  </p>
                )}
              </div>
              <div className="border-t border-border pt-3">
                <h4 className="text-[11px] font-bold text-amber-400 mb-2 flex items-center gap-1">
                  <ArrowUpFromLine size={12} /> Retraits de gains
                </h4>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <Stat label="Retraits loggés" value={selectedUser.conversions_count.toString()} />
                  <Stat label="Jetons retirés" value={(selectedUser.tokens_withdrawn + (selectedUser.tokens_withdrawn_estimated || 0)).toLocaleString()} />
                  <Stat label="€ crédités" value={`${(selectedUser.eur_withdrawn + (selectedUser.eur_withdrawn_estimated || 0)).toFixed(2)} €`} highlight />
                </div>
                {selectedUser.eur_withdrawn_estimated > 0 && (
                  <p className="text-[10px] text-amber-400 mt-1.5">
                    Inclut ~{selectedUser.eur_withdrawn_estimated.toFixed(2)} € reconstitués depuis l'écart total_won − jetons restants
                  </p>
                )}
              </div>
              <div className="border-t border-border pt-3">
                <h4 className="text-[11px] font-bold text-primary mb-2 flex items-center gap-1">
                  <Dices size={12} /> Activité de jeu
                </h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <Stat label="Total spins" value={selectedUser.spins_count.toLocaleString()} />
                  <Stat label="Total misé" value={selectedUser.total_bet.toLocaleString()} />
                  <Stat label="Total gagné (cumul)" value={selectedUser.total_won.toLocaleString()} icon={<TrendingUp size={12} className="text-emerald-400" />} />
                  <Stat label="Total perdu (cumul)" value={selectedUser.total_lost.toLocaleString()} icon={<TrendingDown size={12} className="text-rose-400" />} />
                </div>
                <div className="mt-2">
                  <Stat label="Net (gain - mise)" value={`${selectedUser.total_net >= 0 ? "+" : ""}${selectedUser.total_net.toLocaleString()} jetons`} highlight />
                </div>
              </div>
              {(() => {
                const spent = selectedUser.eur_spent + (selectedUser.eur_spent_estimated || 0);
                const withdrawn = selectedUser.eur_withdrawn + (selectedUser.eur_withdrawn_estimated || 0);
                const balance = spent - withdrawn;
                return (
                  <div className="text-[10px] text-muted-foreground text-center pt-1">
                    Bilan maison: <span className={balance >= 0 ? "text-emerald-400" : "text-rose-400"}>
                      {balance.toFixed(2)} €
                    </span>
                  </div>
                );
              })()}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

const ClickStat = ({ label, value, icon, sub, onClick }: { label: string; value: string; icon?: React.ReactNode; sub?: string; onClick: () => void }) => (
  <button onClick={onClick} className="p-2.5 rounded-lg border bg-background/40 border-border/50 hover:border-primary/50 transition-colors text-left">
    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mb-0.5">
      {icon}
      <span className="truncate">{label}</span>
    </div>
    <p className="text-sm font-semibold tabular-nums text-foreground">{value}</p>
    {sub && <p className="text-[10px] text-primary/70 tabular-nums mt-0.5">{sub}</p>}
  </button>
);

const Stat = ({ label, value, icon, highlight }: { label: string; value: string; icon?: React.ReactNode; highlight?: boolean }) => (
  <div className={`p-2.5 rounded-lg border ${highlight ? "bg-primary/10 border-primary/40" : "bg-background/40 border-border/50"}`}>
    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mb-0.5">
      {icon}
      <span className="truncate">{label}</span>
    </div>
    <p className={`text-sm font-semibold tabular-nums ${highlight ? "text-primary" : "text-foreground"}`}>{value}</p>
  </div>
);

const Field = ({ label, value, onChange, suffix }: { label: string; value: number; onChange: (v: string) => void; suffix?: string }) => (
  <div>
    <label className="text-xs text-muted-foreground flex items-center justify-between mb-1">
      <span>{label}</span>
      {suffix && <span className="text-[10px] text-primary/70">{suffix}</span>}
    </label>
    <Input type="number" value={value} onChange={(e) => onChange(e.target.value)} className="h-9 text-sm" />
  </div>
);

const PayoutInput = ({ symbol, value, onChange }: { symbol: string; value: number; onChange: (v: string) => void }) => (
  <div className="flex items-center gap-2 p-2 rounded-lg bg-background/40 border border-border/50">
    <span className="text-2xl shrink-0">{symbol}</span>
    <Input type="number" className="h-8 text-xs" value={value} onChange={(e) => onChange(e.target.value)} />
  </div>
);

export default AdminCasino;
