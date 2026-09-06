import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import {
  ArrowLeft, Ticket, Loader2, Coins, Trophy, ShoppingCart, MessageCircle,
  Users, Clock, Gift, Minus, Plus, BarChart3, Sparkles, ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";
import { toast } from "sonner";
import { lotteryAction } from "@/lib/lottery/lottery.functions";
import { optimizedStorageUrl } from "@/lib/supabaseImage";
import { cn } from "@/lib/utils";
import CachedImage from "@/components/CachedImage";

type Prize = {
  id: string;
  product: { id: string; name: string | null; price: number; image_url: string | null } | null;
  variant: { id: string; label: string } | null;
};

type Giveaway = {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  starts_at: string;
  ends_at: string;
  ticket_cost_points: number;
  status: string;
  prizes: Prize[];
  total_tickets: number;
  participants: number;
  leaderboard: { user_id: string; username: string; tickets: number }[];
  winners: { id: string; username: string; prize: Prize | null }[];
  my_tickets: number;
};

type Win = {
  id: string;
  giveaway_title: string;
  redemption_id: string | null;
  status: string;
  product_name: string | null;
  variant_label: string | null;
};

const remaining = (iso: string) => {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Terminé";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (d > 0) return `${d}j ${h}h`;
  if (h > 0) return `${h}h ${m}min`;
  return `${m} min`;
};

const isEnded = (g: Giveaway) => new Date(g.ends_at).getTime() <= Date.now() || g.status === "drawn";
const notStartedYet = (g: Giveaway) => new Date(g.starts_at).getTime() > Date.now();

const PrizeThumb = ({ prize, size = 96 }: { prize: Prize; size?: number }) => {
  const originalUrl = prize.product?.image_url;
  const url = optimizedStorageUrl(originalUrl, {
    width: size * 2,
    height: size * 2,
    quality: 70,
    resize: "cover",
  });
  return url ? (
    <CachedImage
      src={url}
      fallbackSrc={originalUrl || undefined}
      alt={prize.product?.name || "Lot"}
      width={size * 2}
      height={size * 2}
      loading="lazy"
      decoding="async"
      className="h-full w-full object-cover"
    />
  ) : (
    <div className="flex h-full w-full items-center justify-center bg-muted">
      <Gift className="text-muted-foreground" size={20} />
    </div>
  );
};

/** Bande des 3 premières vignettes de lots avec badge du total. */
const PrizeStrip = ({ prizes, muted }: { prizes: Prize[]; muted?: boolean }) => (
  <div className="space-y-2">
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Gift size={13} className="text-primary" />
      <span>Lots à gagner</span>
      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">{prizes.length}</span>
    </div>
    <div className="grid grid-cols-3 gap-2">
      {prizes.slice(0, 3).map((p) => (
        <div key={p.id} className={cn("space-y-1", muted && "opacity-70")}>
          <div className="relative aspect-square overflow-hidden rounded-xl border border-border/60 bg-muted/40">
            <PrizeThumb prize={p} />
          </div>
          <p className="truncate text-[11px] font-medium text-foreground">{p.product?.name || "Lot"}</p>
          {p.variant && <p className="truncate text-[10px] text-muted-foreground">{p.variant.label}</p>}
        </div>
      ))}
      {prizes.length === 0 && (
        <p className="col-span-3 text-xs text-muted-foreground">Lots à annoncer.</p>
      )}
    </div>
  </div>
);

const Stat = ({ icon, value, label, tone }: { icon: React.ReactNode; value: string; label: string; tone?: string }) => (
  <div className="flex-1 rounded-xl bg-muted/40 px-3 py-2 text-center">
    <div className="mb-0.5 flex items-center justify-center text-muted-foreground">{icon}</div>
    <p className={cn("text-sm font-bold text-foreground", tone)}>{value}</p>
    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
  </div>
);

const RANK_STYLES = [
  "bg-gradient-to-r from-amber-400/25 to-transparent border-amber-400/50 text-amber-300",
  "bg-gradient-to-r from-slate-300/20 to-transparent border-slate-300/40 text-slate-200",
  "bg-gradient-to-r from-orange-500/20 to-transparent border-orange-500/40 text-orange-300",
];

/** Classement des participants, affiché directement dans la fiche du concours. */
const Leaderboard = ({
  rows,
  total,
  meId,
}: {
  rows: { user_id: string; username: string; tickets: number }[];
  total: number;
  meId?: string;
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
        <BarChart3 size={13} className="text-primary" /> Classement des participants
      </p>
      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">{rows.length}</span>
    </div>
    {rows.length === 0 ? (
      <p className="rounded-2xl bg-muted/40 p-3 text-sm text-muted-foreground">
        Aucune participation pour l'instant — sois le premier !
      </p>
    ) : (
      <div className="space-y-1.5">
        {rows.map((l, i) => {
          const pct = total > 0 ? Math.max(4, Math.round((l.tickets / total) * 100)) : 0;
          const me = !!meId && l.user_id === meId;
          return (
            <div
              key={l.user_id}
              className={cn(
                "relative overflow-hidden rounded-xl border px-3 py-2",
                RANK_STYLES[i] || "border-border/60 bg-muted/30 text-muted-foreground",
                me && "ring-1 ring-primary",
              )}
            >
              <div
                className="absolute inset-y-0 left-0 bg-primary/10"
                style={{ width: `${pct}%` }}
                aria-hidden
              />
              <div className="relative flex items-center gap-3">
                <div
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                    i < 3 ? "bg-black/30" : "bg-muted",
                  )}
                >
                  {i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {l.username}
                    {me && <span className="ml-1 text-[10px] font-bold uppercase text-primary">toi</span>}
                  </p>
                  <p className="text-[10px] text-muted-foreground">{pct}% des tickets</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold text-primary">{l.tickets.toLocaleString("fr-FR")}</p>
                  <p className="text-[10px] uppercase text-muted-foreground">tickets</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    )}
  </div>
);


const LotteriesPage = () => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { user, refreshUser } = useAuth();
  const { refreshCart } = useCart();
  const [items, setItems] = useState<Giveaway[]>([]);
  const [wins, setWins] = useState<Win[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<string | null>(null);
  const [tab, setTab] = useState<"active" | "finished">("active");
  const [mineOnly, setMineOnly] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [claim, setClaim] = useState<Win | null>(null);
  
  const [, setTick] = useState(0);

  const call = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    const token = localStorage.getItem("plugs_market_token");
    const data: any = await lotteryAction({ data: { action, session_token: token, ...extra } });
    if (!data?.success) throw new Error(data?.error || "Erreur");
    return data;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pub, mine] = await Promise.all([
        call("public_list"),
        user ? call("my_wins").catch(() => ({ wins: [] })) : Promise.resolve({ wins: [] }),
      ]);
      setItems((pub.giveaways || []) as Giveaway[]);
      setWins(((mine as any).wins || []) as Win[]);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [call, user]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const active = useMemo(() => items.filter((g) => !isEnded(g)), [items]);
  const finished = useMemo(() => items.filter((g) => isEnded(g)), [items]);
  const visible = useMemo(() => {
    const list = tab === "active" ? active : finished;
    return tab === "active" && mineOnly ? list.filter((g) => g.my_tickets > 0) : list;
  }, [tab, mineOnly, active, finished]);

  const detail = useMemo(() => items.find((g) => g.id === detailId) || null, [items, detailId]);

  const openDetail = (g: Giveaway) => { setDetailId(g.id); setQty(1); };

  const buy = async (g: Giveaway) => {
    if (!user) { toast.error("Connecte-toi pour participer"); return; }
    const n = Math.max(1, Math.floor(qty || 1));
    const cost = n * g.ticket_cost_points;
    if ((user.points_balance ?? 0) < cost) { toast.error("Solde de points insuffisant"); return; }
    setWorking(g.id);
    try {
      await call("buy_tickets", { giveaway_id: g.id, tickets: n });
      toast.success(`Participation enregistrée avec ${n} ticket(s) 🎉`);
      await Promise.all([refreshUser(), load()]);
      setQty(1);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setWorking(null);
    }
  };

  const claimCart = async (w: Win) => {
    setWorking(w.id);
    try {
      await call("claim_to_cart", { redemption_id: w.redemption_id });
      toast.success("Lot ajouté gratuitement à ton panier");
      setClaim(null);
      await Promise.all([refreshCart(), load()]);
      navigate("/cart");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setWorking(null);
    }
  };

  const claimTicket = async (w: Win) => {
    setWorking(w.id);
    try {
      const d = await call("claim_via_ticket", { redemption_id: w.redemption_id });
      toast.success("Ticket créé — l'équipe va te livrer ton lot");
      setClaim(null);
      await load();
      if (d.order_id) navigate(`/?tab=contact&orders=1&ticket=${d.order_id}`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setWorking(null);
    }
  };

  const pendingWins = wins.filter((w) => w.status === "pending" && w.redemption_id);

  return (
    <>
      <TelegramPageHeader title="Loteries" icon={<Ticket className="text-primary shrink-0" size={18} />} />
      <div className="px-4 py-5 pb-28 max-w-2xl mx-auto">
        {!isTelegram && (
          <div className="flex items-center gap-3 mb-5">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Ticket className="text-primary" size={24} />
            <h2 className="font-display text-2xl font-bold neon-text flex-1">Loteries</h2>
          </div>
        )}

        {user && (
          <div className="relative mb-5 overflow-hidden rounded-2xl bg-gradient-to-r from-primary/20 via-accent/15 to-transparent p-4 card-neon-border">
            <Sparkles className="absolute -right-2 -top-2 text-primary/25" size={72} />
            <div className="relative flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/20">
                <Coins className="text-primary" size={22} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-muted-foreground">Ton solde de points</p>
                <p className="font-display text-2xl font-bold text-foreground">
                  {(user.points_balance ?? 0).toLocaleString("fr-FR")} <span className="text-base text-primary">pts</span>
                </p>
              </div>
            </div>
          </div>
        )}

        {pendingWins.length > 0 && (
          <div className="mb-5 space-y-2 rounded-2xl border border-primary/40 bg-primary/5 p-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Trophy size={16} className="text-primary" /> Tes lots gagnés
            </p>
            {pendingWins.map((w) => (
              <div key={w.id} className="flex items-center gap-3 rounded-xl bg-card p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{w.product_name || "Lot"}</p>
                  {w.variant_label && <p className="truncate text-xs text-muted-foreground">{w.variant_label}</p>}
                  <p className="truncate text-[11px] text-muted-foreground">{w.giveaway_title}</p>
                </div>
                <Button size="sm" className="bg-gradient-to-r from-primary to-accent" onClick={() => setClaim(w)}>
                  Récupérer
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Onglets */}
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-2xl bg-muted/40 p-1">
          {([["active", "En cours", active.length], ["finished", "Terminés", finished.length]] as const).map(([k, label, n]) => (
            <button
              key={k}
              onClick={() => setTab(k as "active" | "finished")}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors",
                tab === k ? "bg-gradient-to-r from-primary to-accent text-primary-foreground shadow" : "text-muted-foreground",
              )}
            >
              {label}
              <span className={cn("rounded-full px-1.5 text-[11px]", tab === k ? "bg-black/20" : "bg-muted")}>{n}</span>
            </button>
          ))}
        </div>

        {tab === "active" && user && (
          <div className="mb-4 flex gap-2">
            {([["all", "Tous"], ["mine", "Mes participations"]] as const).map(([k, label]) => {
              const on = (k === "mine") === mineOnly;
              return (
                <button
                  key={k}
                  onClick={() => setMineOnly(k === "mine")}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    on ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
        ) : visible.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">
            {tab === "active" ? "Aucun concours en cours pour le moment." : "Aucun concours terminé."}
          </p>
        ) : (
          <div className="space-y-4">
            {visible.map((g) => {
              const upcoming = notStartedYet(g);
              const ended = isEnded(g);
              return (
                <div key={g.id} className="overflow-hidden rounded-2xl bg-card card-neon-border">
                  {g.image_url && (
                    <img src={optimizedStorageUrl(g.image_url, { width: 800 })} alt={g.title} className="h-28 w-full object-cover" />
                  )}
                  <div className="space-y-3 p-4">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-lg font-bold leading-tight text-foreground">{g.title}</p>
                        {g.description && <p className="line-clamp-2 text-xs text-muted-foreground">{g.description}</p>}
                      </div>
                      {upcoming && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400">À venir</span>}
                      {ended && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">Terminé</span>}
                    </div>

                    <PrizeStrip prizes={g.prizes} muted={ended} />

                    <div className="flex gap-2">
                      <Stat icon={<Ticket size={14} />} value={g.total_tickets.toLocaleString("fr-FR")} label="Tickets placés" />
                      <Stat icon={<Users size={14} />} value={String(g.participants)} label="Participants" />
                      <Stat
                        icon={<Clock size={14} />}
                        value={ended ? new Date(g.ends_at).toLocaleDateString("fr-FR") : upcoming ? new Date(g.starts_at).toLocaleDateString("fr-FR") : remaining(g.ends_at)}
                        label={ended ? "Fin" : upcoming ? "Début" : "Temps restant"}
                        tone={!ended && !upcoming ? "text-primary" : undefined}
                      />
                    </div>

                    {g.my_tickets > 0 && (
                      <p className="text-xs font-semibold text-primary">🎟️ Tes tickets : {g.my_tickets.toLocaleString("fr-FR")}</p>
                    )}

                    <Button
                      className={cn("w-full", !ended && "bg-gradient-to-r from-primary to-accent")}
                      variant={ended ? "outline" : "default"}
                      onClick={() => openDetail(g)}
                    >
                      {ended ? <><Trophy size={16} className="mr-2" /> Voir les résultats</> : <><Ticket size={16} className="mr-2" /> Participer</>}
                      <ChevronRight size={16} className="ml-1 opacity-70" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Fiche concours */}
      <Dialog open={!!detail} onOpenChange={(v) => { if (!v) setDetailId(null); }}>
        <DialogContent className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto">
          {detail && (() => {
            const ended = isEnded(detail);
            const upcoming = notStartedYet(detail);
            const cost = Math.max(1, qty) * detail.ticket_cost_points;
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="font-display text-xl">{detail.title}</DialogTitle>
                  <DialogDescription className="whitespace-pre-wrap">
                    {detail.description || "Achète des tickets avec tes points et tente ta chance."}
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                  <div className="flex gap-2">
                    <Stat icon={<Users size={14} />} value={String(detail.participants)} label="Participants" />
                    <Stat icon={<Gift size={14} />} value={String(detail.prizes.length)} label="Lots" />
                    <Stat
                      icon={<Clock size={14} />}
                      value={ended ? "Terminé" : upcoming ? "Bientôt" : remaining(detail.ends_at)}
                      label="Temps restant"
                      tone={!ended && !upcoming ? "text-primary" : undefined}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Stat icon={<Ticket size={14} />} value={detail.total_tickets.toLocaleString("fr-FR")} label="Tickets totaux" />
                    <Stat icon={<Ticket size={14} />} value={detail.my_tickets.toLocaleString("fr-FR")} label="Mes tickets" tone="text-primary" />
                  </div>

                  {!ended && (
                    <div className="space-y-2 rounded-2xl bg-muted/40 p-3">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Nombre de tickets</span>
                        <span>{detail.ticket_cost_points} pt / ticket</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="icon" onClick={() => setQty((n) => Math.max(1, n - 1))} aria-label="Retirer un ticket">
                          <Minus size={16} />
                        </Button>
                        <Input
                          type="number"
                          min={1}
                          inputMode="numeric"
                          className="h-10 flex-1 text-center text-base font-bold"
                          value={qty}
                          onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                        />
                        <Button variant="outline" size="icon" onClick={() => setQty((n) => n + 1)} aria-label="Ajouter un ticket">
                          <Plus size={16} />
                        </Button>
                      </div>
                      <Button
                        className="w-full bg-gradient-to-r from-primary to-accent"
                        disabled={!user || upcoming || working === detail.id}
                        onClick={() => buy(detail)}
                      >
                        {working === detail.id
                          ? <Loader2 size={16} className="animate-spin" />
                          : <><Ticket size={16} className="mr-2" /> Ajouter {qty} ticket(s) — {cost.toLocaleString("fr-FR")} pts</>}
                      </Button>
                      {!user && <p className="text-center text-xs text-muted-foreground">Connecte-toi pour participer.</p>}
                      {upcoming && <p className="text-center text-xs text-amber-400">Le concours démarre le {new Date(detail.starts_at).toLocaleString("fr-FR")}.</p>}
                      {detail.my_tickets > 0 && (
                        <p className="text-center text-xs font-medium text-emerald-400">
                          🎟️ Tu as {detail.my_tickets.toLocaleString("fr-FR")} ticket(s) dans ce concours !
                        </p>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
                      <Gift size={13} className="text-primary" /> Lots à gagner ({detail.prizes.length})
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {detail.prizes.map((p, i) => (
                        <div key={p.id} className="space-y-1">
                          <div className="relative aspect-square overflow-hidden rounded-xl border border-border/60 bg-muted/40">
                            <PrizeThumb prize={p} />
                            <span className="absolute left-1 top-1 rounded-md bg-black/60 px-1.5 text-[10px] font-bold text-white">#{i + 1}</span>
                          </div>
                          <p className="truncate text-[11px] font-medium">{p.product?.name || "Lot"}</p>
                          {p.variant && <p className="truncate text-[10px] text-muted-foreground">{p.variant.label}</p>}
                        </div>
                      ))}
                    </div>
                  </div>

                  {ended && (
                    <div className="space-y-1 rounded-2xl bg-muted/40 p-3">
                      <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
                        <Trophy size={13} className="text-primary" /> Résultats
                      </p>
                      {detail.status !== "drawn" ? (
                        <p className="text-sm text-amber-400">Tirage au sort en cours…</p>
                      ) : detail.winners.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Aucun participant.</p>
                      ) : detail.winners.map((w) => (
                        <p key={w.id} className="text-sm">🏆 <span className="font-semibold">{w.username}</span> — {w.prize?.product?.name || "Lot"}{w.prize?.variant ? ` (${w.prize.variant.label})` : ""}</p>
                      ))}
                    </div>
                  )}

                  <Leaderboard rows={detail.leaderboard} total={detail.total_tickets} meId={user?.id} />
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>


      <Dialog open={!!claim} onOpenChange={(v) => { if (!v) setClaim(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-sm">
          <DialogHeader>
            <DialogTitle>Récupérer ton lot</DialogTitle>
            <DialogDescription>
              {claim?.product_name}{claim?.variant_label ? ` — ${claim.variant_label}` : ""} — récupérable une seule fois.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Button className="w-full" disabled={!!working} onClick={() => claim && claimCart(claim)}>
              <ShoppingCart size={16} className="mr-2" /> Ajouter au panier (gratuit)
            </Button>
            <Button variant="outline" className="w-full" disabled={!!working} onClick={() => claim && claimTicket(claim)}>
              <MessageCircle size={16} className="mr-2" /> Commander via un ticket support
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default LotteriesPage;
