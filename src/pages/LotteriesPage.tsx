import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import { ArrowLeft, Ticket, Loader2, Coins, Trophy, ShoppingCart, MessageCircle, Users, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";
import { toast } from "sonner";
import { lotteryAction } from "@/lib/lottery/lottery.functions";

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

const LotteriesPage = () => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const { user, refreshUser } = useAuth();
  const { refreshCart } = useCart();
  const [items, setItems] = useState<Giveaway[]>([]);
  const [wins, setWins] = useState<Win[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [claim, setClaim] = useState<Win | null>(null);
  const [board, setBoard] = useState<Giveaway | null>(null);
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

  const buy = async (g: Giveaway) => {
    if (!user) { toast.error("Connecte-toi pour participer"); return; }
    const n = Math.floor(Number(amounts[g.id] || "1"));
    if (!Number.isFinite(n) || n < 1) { toast.error("Nombre de tickets invalide"); return; }
    const cost = n * g.ticket_cost_points;
    if ((user.points_balance ?? 0) < cost) { toast.error("Solde de points insuffisant"); return; }
    if (!confirm(`Acheter ${n} ticket(s) pour ${cost.toLocaleString("fr-FR")} points ?`)) return;
    setWorking(g.id);
    try {
      await call("buy_tickets", { giveaway_id: g.id, tickets: n });
      toast.success(`${n} ticket(s) enregistré(s)`);
      await Promise.all([refreshUser(), load()]);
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
      <div className="px-4 py-6 pb-24 max-w-2xl mx-auto">
        {!isTelegram && (
          <div className="flex items-center gap-3 mb-6">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="shrink-0">
              <ArrowLeft size={20} />
            </Button>
            <Ticket className="text-primary" size={24} />
            <h2 className="font-display text-2xl font-bold neon-text flex-1">Loteries</h2>
          </div>
        )}

        {user && (
          <div className="flex items-center gap-3 p-4 rounded-2xl bg-card card-neon-border mb-6">
            <Coins className="text-primary" size={22} />
            <div className="flex-1">
              <p className="text-xs text-muted-foreground">Solde Points</p>
              <p className="text-xl font-bold text-foreground">{(user.points_balance ?? 0).toLocaleString("fr-FR")} pts</p>
            </div>
          </div>
        )}

        {pendingWins.length > 0 && (
          <div className="mb-6 space-y-2">
            <p className="text-sm font-semibold text-foreground flex items-center gap-2"><Trophy size={16} className="text-primary" /> Tes lots gagnés</p>
            {pendingWins.map((w) => (
              <div key={w.id} className="flex items-center gap-3 p-3 rounded-2xl bg-card card-neon-border">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{w.product_name || "Lot"}</p>
                  {w.variant_label && <p className="text-xs text-muted-foreground truncate">{w.variant_label}</p>}
                  <p className="text-[11px] text-muted-foreground truncate">{w.giveaway_title}</p>
                </div>
                <Button size="sm" className="bg-gradient-to-r from-primary to-accent" onClick={() => setClaim(w)}>
                  Récupérer
                </Button>
              </div>
            ))}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground text-center py-12">Aucun concours en cours pour le moment.</p>
        ) : (
          <div className="space-y-4">
            {items.map((g) => {
              const ended = new Date(g.ends_at).getTime() <= Date.now() || g.status === "drawn";
              const notStarted = new Date(g.starts_at).getTime() > Date.now();
              return (
                <div key={g.id} className="rounded-2xl bg-card card-neon-border overflow-hidden">
                  {g.image_url && <img src={g.image_url} alt={g.title} className="w-full h-32 object-cover" />}
                  <div className="p-4 space-y-3">
                    <div>
                      <p className="font-display text-lg font-bold text-foreground">{g.title}</p>
                      {g.description && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{g.description}</p>}
                      <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                        <Clock size={12} /> {ended ? "Terminé" : notStarted ? `Démarre le ${new Date(g.starts_at).toLocaleDateString("fr-FR")}` : `Fin dans ${remaining(g.ends_at)}`}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">{g.prizes.length} lot(s) à gagner</p>
                      {g.prizes.map((p, i) => (
                        <div key={p.id} className="flex items-center gap-2">
                          {p.product?.image_url ? (
                            <img src={p.product.image_url} alt="" className="w-9 h-9 rounded-lg object-cover" />
                          ) : <div className="w-9 h-9 rounded-lg bg-muted" />}
                          <p className="text-sm truncate">
                            🎁 {i + 1}. {p.product?.name || "—"}{p.variant ? ` — ${p.variant.label}` : ""}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between text-sm">
                      <button className="flex items-center gap-1 text-muted-foreground" onClick={() => setBoard(g)}>
                        <Users size={14} /> {g.participants} participant(s) · {g.total_tickets.toLocaleString("fr-FR")} tickets
                      </button>
                      <span className="text-primary font-semibold">Mes tickets : {g.my_tickets.toLocaleString("fr-FR")}</span>
                    </div>

                    {g.status === "drawn" ? (
                      <div className="space-y-1 pt-1 border-t border-border/40">
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">Gagnants</p>
                        {g.winners.length === 0 ? (
                          <p className="text-sm text-muted-foreground">Aucun participant.</p>
                        ) : g.winners.map((w) => (
                          <p key={w.id} className="text-sm">🏆 <span className="font-semibold">{w.username}</span> — {w.prize?.product?.name || "Lot"}</p>
                        ))}
                      </div>
                    ) : ended ? (
                      <p className="text-sm text-amber-400">Tirage au sort en cours…</p>
                    ) : (
                      <div className="flex gap-2 items-center">
                        <Input
                          type="number"
                          min={1}
                          inputMode="numeric"
                          className="h-10 w-24"
                          placeholder="1"
                          value={amounts[g.id] ?? ""}
                          onChange={(e) => setAmounts((prev) => ({ ...prev, [g.id]: e.target.value }))}
                        />
                        <Button
                          className="flex-1 bg-gradient-to-r from-primary to-accent"
                          disabled={!user || notStarted || working === g.id}
                          onClick={() => buy(g)}
                        >
                          {working === g.id ? <Loader2 size={16} className="animate-spin" /> : (
                            <><Ticket size={16} className="mr-1" /> Participer ({g.ticket_cost_points} pt/ticket)</>
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={!!board} onOpenChange={(v) => { if (!v) setBoard(null); }}>
        <DialogContent className="max-w-sm max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Classement</DialogTitle>
            <DialogDescription>Participants classés par nombre de tickets placés.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            {(board?.leaderboard || []).map((l, i) => (
              <p key={l.user_id} className="text-sm flex justify-between">
                <span>{i + 1}. {l.username}</span>
                <span className="text-primary font-semibold">{l.tickets.toLocaleString("fr-FR")}</span>
              </p>
            ))}
            {(board?.leaderboard || []).length === 0 && <p className="text-sm text-muted-foreground">Aucune participation.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!claim} onOpenChange={(v) => { if (!v) setClaim(null); }}>
        <DialogContent className="max-w-sm">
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
