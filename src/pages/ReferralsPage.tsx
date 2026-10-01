import { useEffect, useState } from "react";
import { fetchReferralTiers } from "@/lib/referrals/referral-tiers.functions";
import ScrollToTopButton from "@/components/ScrollToTopButton";
import TelegramPageHeader from "@/components/TelegramPageHeader";
import { useTelegram } from "@/hooks/useTelegram";
import {
  ArrowLeft,
  Copy,
  Check,
  Link2,
  Users,
  Trophy,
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
  Gift,
} from "lucide-react";
import { useNavigate } from "@/lib/router-compat";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { scrollToPageTop } from "@/lib/scroll";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { userReferralAction } from "@/lib/referrals/user-referral.functions";

const ICON_LIBRARY: Record<string, React.ElementType> = {
  CircleDot, Zap, Flame, Sparkles, Star, Rocket, Diamond, Crown, Trophy,
  PartyPopper, Award, Medal, Heart, Shield, Target, Bolt, Gem, Flag, Coins, Gift,
};

type TierStep = { id: string; min: number; label: string; icon: React.ElementType; iconName: string; pointsReward: number };

function getTier(steps: TierStep[], count: number) {
  if (steps.length === 0) {
    return { label: "—", current: null as TierStep | null, next: null as TierStep | null, currentIdx: -1 };
  }
  let currentIdx = 0;
  for (let i = 0; i < steps.length; i++) {
    if (count >= steps[i].min) currentIdx = i;
  }
  const current = steps[currentIdx];
  const next = currentIdx < steps.length - 1 ? steps[currentIdx + 1] : null;
  return { label: current.label, current, next, currentIdx };
}

type LeaderboardEntry = {
  is_me?: boolean;
  username: string;
  avatar_url: string | null;
  count: number;
};

const ReferralsPage = ({ onBack }: { onBack?: () => void } = {}) => {
  const navigate = useNavigate();
  const { isTelegram } = useTelegram();
  const [loading, setLoading] = useState(true);
  const [referralLink, setReferralLink] = useState<string | null>(null);
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [referralCount, setReferralCount] = useState(0);
  const [botMissing, setBotMissing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [tierDialogOpen, setTierDialogOpen] = useState(false);
  const [tierSteps, setTierSteps] = useState<TierStep[]>([]);
  const [pointsBalance, setPointsBalance] = useState<number | null>(null);
  const [claimablePoints, setClaimablePoints] = useState(0);
  const [telegramOnly, setTelegramOnly] = useState(false);
  const [claiming, setClaiming] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const tiers = await fetchReferralTiers();
        if (cancelled) return;
        if (Array.isArray(tiers)) {
          const steps: TierStep[] = tiers
            .map((t) => ({
              id: t.id,
              label: t.label,
              min: Number(t.min_referrals) || 0,
              iconName: t.icon,
              icon: ICON_LIBRARY[t.icon] || Trophy,
              pointsReward: Number(t.points_reward) || 0,
            }))
            .sort((a: TierStep, b: TierStep) => a.min - b.min);
          setTierSteps(steps);
        }
      } catch (e) {
        console.error("[tiers] load failed:", e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    scrollToPageTop();
  }, []);

  useEffect(() => {
    const load = async () => {
      const token = localStorage.getItem("plugs_market_token");
      // Telegram WebApp initData lets non-registered users still load their
      // personal referral link (tied to their Telegram profile).
      const { loadTelegramScript, getTelegramInitData } = await import("@/lib/telegram");
      await loadTelegramScript();
      const tgInitData = getTelegramInitData();

      if (!token && !tgInitData) {
        setLoading(false);
        return;
      }
      try {
        const body: Record<string, unknown> = { action: "get" };
        if (token) body.session_token = token;
        if (tgInitData) body.tg_init_data = tgInitData;
        const [getRes, lbRes] = await Promise.all([
          userReferralAction({ data: body }),
          token
            ? userReferralAction({ data: { action: "leaderboard", session_token: token } })
            : Promise.resolve({ success: true, leaderboard: [] } as any),
        ]);
        const data = getRes as any;
        if (data?.success) {
          setReferralCode(data.referral_code || null);
          setReferralLink(data.referral_link || null);
          setReferralCount(data.referral_count || 0);
          setBotMissing(!data.bot_username);
          setTelegramOnly(!!data.telegram_only);
          setPointsBalance(
            typeof data.points_balance === "number" ? data.points_balance : null,
          );
          setClaimablePoints(Number(data.claimable_points || 0));
        }
        if ((lbRes as any)?.success) {
          setLeaderboard((lbRes as any).leaderboard || []);
        }
      } catch (e) {
        console.error("[referrals] load failed:", e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleBack = () => {
    if (onBack) return onBack();
    if (window.history.length > 1) navigate(-1);
    else navigate("/?tab=contact");
  };

  const handleCopy = async () => {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
      setCopied(true);
      toast.success("Lien copié !");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Impossible de copier le lien");
    }
  };

  const tier = getTier(tierSteps, referralCount);
  const isVip = tier.label === "VIP";

  const [myReferralsOpen, setMyReferralsOpen] = useState(false);
  const [myReferrals, setMyReferrals] = useState<Array<{
    chat_id: number;
    username: string | null;
    first_name: string | null;
    last_name: string | null;
    photo_url: string | null;
    referred_at: string | null;
  }>>([]);
  const [myReferralsLoading, setMyReferralsLoading] = useState(false);

  const openMyReferrals = async () => {
    setMyReferralsOpen(true);
    const token = localStorage.getItem("plugs_market_token");
    const { loadTelegramScript, getTelegramInitData } = await import("@/lib/telegram");
    await loadTelegramScript();
    const tgInitData = getTelegramInitData();
    if (!token && !tgInitData) return;
    setMyReferralsLoading(true);
    try {
      const body: Record<string, unknown> = { action: "my_referrals" };
      if (token) body.session_token = token;
      if (tgInitData) body.tg_init_data = tgInitData;
      const data = await userReferralAction({ data: body });
      if (data?.success) setMyReferrals(data.referrals || []);
    } catch (e) {
      console.error("[my_referrals]", e);
      toast.error("Impossible de charger vos parrainés");
    } finally {
      setMyReferralsLoading(false);
    }
  };

  const handleClaim = async () => {
    const token = localStorage.getItem("plugs_market_token");
    if (!token) {
      toast.error("Connectez-vous pour récupérer vos gains");
      return;
    }
    if (claimablePoints <= 0) return;
    setClaiming(true);
    try {
      const data = await userReferralAction({ data: { action: "claim_points", session_token: token } });
      if (!data?.success) throw new Error(data?.error || "Erreur");
      toast.success(`+${data.claimed_points} points récupérés !`);
      setPointsBalance(Number(data.points_balance ?? 0));
      setClaimablePoints(0);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setClaiming(false);
    }
  };

  return (
    <>
      {/* Mini App Telegram : titre dans la bande des contrôles natifs */}
      <TelegramPageHeader title="Parrainages" />
      <div className={`px-4 py-6 max-w-2xl mx-auto ${onBack ? "pb-24" : "pb-12"}`}>
      {!onBack && <ScrollToTopButton bottomOffset={24} />}
      {(!isTelegram || onBack) && (
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={handleBack} className="shrink-0">
            <ArrowLeft size={20} />
          </Button>
          <h2 className="font-display text-2xl font-bold neon-text">Parrainages</h2>
        </div>
      )}

      {loading ? (
        <div className="text-center text-sm text-muted-foreground py-8">Chargement…</div>
      ) : botMissing ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-center text-muted-foreground">
          Le bot Telegram n'est pas encore configuré. Le lien de parrainage sera disponible dès que l'administrateur l'aura connecté.
        </div>
      ) : referralLink ? (
        <>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <button
              type="button"
              onClick={openMyReferrals}
              className="rounded-2xl border border-primary/30 bg-card/60 backdrop-blur-md p-4 flex flex-col items-center justify-center gap-1 text-left transition hover:border-primary/60 hover:bg-card/80 active:scale-[0.98]"
            >
              <Users size={20} className="text-primary mb-1" />
              <span className="text-2xl font-bold text-foreground">{referralCount}</span>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Parrainés
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTierDialogOpen(true)}
              className={`rounded-2xl border ${isVip ? "border-yellow-400/50" : "border-primary/30"} bg-card/60 backdrop-blur-md p-4 flex flex-col items-center justify-center gap-1 text-left transition hover:border-primary/60 hover:bg-card/80 active:scale-[0.98]`}
            >
              <Trophy size={20} className={isVip ? "text-yellow-400 mb-1" : "text-primary mb-1"} />
              <span className={`text-2xl font-bold ${isVip ? "text-yellow-400" : "text-foreground"}`}>
                {tier.label}
              </span>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {tier.next ? `${tier.next.min - referralCount} avant ${tier.next.label}` : "Niveau max"}
              </span>
            </button>
          </div>

          {/* Points & claim */}
          {telegramOnly ? (
            <div className="rounded-2xl border border-primary/30 bg-card/60 backdrop-blur-md p-4 mb-4 flex items-center gap-3">
              <Coins size={22} className="text-primary shrink-0" />
              <div className="flex-1 text-xs text-muted-foreground">
                Liez votre compte Telegram à un compte du site pour débloquer et récupérer vos points de parrainage.
              </div>
            </div>
          ) : pointsBalance !== null ? (
            <div className="rounded-2xl border border-primary/30 bg-card/60 backdrop-blur-md p-4 mb-4 shadow-[0_0_30px_rgba(139,92,246,0.15)]">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-primary/15 border border-primary/40 flex items-center justify-center shrink-0">
                  <Coins size={22} className="text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Solde de points
                  </div>
                  <div className="text-2xl font-bold text-foreground leading-tight">
                    {pointsBalance}
                  </div>
                </div>
                {claimablePoints > 0 && (
                  <div className="text-right shrink-0">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">À récupérer</div>
                    <div className="text-lg font-bold text-primary">+{claimablePoints}</div>
                  </div>
                )}
              </div>
              <Button
                onClick={handleClaim}
                disabled={claimablePoints <= 0 || claiming}
                className="w-full mt-3 gap-2 bg-gradient-to-r from-primary to-secondary hover:opacity-90"
                size="lg"
              >
                <Gift size={18} />
                {claimablePoints > 0
                  ? claiming
                    ? "Récupération…"
                    : `Récupérer mes gains (+${claimablePoints} pts)`
                  : "Aucun gain à récupérer"}
              </Button>
            </div>
          ) : null}

          {/* Progress bar des paliers */}
          <div className="rounded-2xl border border-primary/30 bg-card/60 backdrop-blur-md p-5 mb-4 shadow-[0_0_30px_rgba(139,92,246,0.15)]">
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-primary" />
              <span className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                Progression des paliers
              </span>
            </div>

            <div className="relative">
              {/* Barre de fond */}
              <div className="h-2 bg-background/50 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-primary to-secondary rounded-full transition-all duration-500"
                  style={{
                    width: `${(() => {
                      const steps = tierSteps;
                      const currentIdx = steps.findIndex((s, i) => {
                        const next = steps[i + 1];
                        return referralCount >= s.min && (!next || referralCount < next.min);
                      });
                      if (currentIdx === -1) return "100%";
                      if (currentIdx === steps.length - 1) return "100%";
                      const currentStep = steps[currentIdx];
                      const nextStep = steps[currentIdx + 1];
                      const range = nextStep.min - currentStep.min;
                      const progress = referralCount - currentStep.min;
                      const pct = ((currentIdx + progress / range) / (steps.length - 1)) * 100;
                      return `${Math.min(100, Math.max(0, pct))}%`;
                    })()}`,
                  }}
                />
              </div>

              {/* Marqueurs de paliers */}
              <div className="flex justify-between items-start mt-3 px-1">
                {tierSteps.map((step) => {
                  const Icon = step.icon;
                  const isReached = referralCount >= step.min;
                  return (
                    <div key={step.min} className="flex flex-col items-center justify-center gap-0.5 min-w-0">
                      <Icon
                        size={18}
                        className={`shrink-0 ${
                          isReached ? "text-primary" : "text-muted-foreground/40"
                        }`}
                      />
                      <span
                        className={`text-[9px] font-semibold leading-none ${
                          isReached ? "text-primary" : "text-muted-foreground/40"
                        }`}
                      >
                        {step.min}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-primary/30 bg-card/60 backdrop-blur-md p-5 shadow-[0_0_30px_rgba(139,92,246,0.15)]">
            <div className="flex items-center gap-2 mb-3">
              <Link2 size={16} className="text-primary" />
              <span className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                Votre lien de parrainage
              </span>
            </div>

            <div className="rounded-lg bg-background/50 border border-primary/20 px-3 py-3 mb-4 overflow-x-auto whitespace-nowrap text-sm font-mono text-foreground">
              {referralLink}
            </div>

            <Button
              onClick={handleCopy}
              className="w-full gap-2 bg-gradient-to-r from-primary to-secondary hover:opacity-90"
              size="lg"
            >
              {copied ? (
                <>
                  <Check size={18} /> Copié !
                </>
              ) : (
                <>
                  <Copy size={18} /> Copier le lien
                </>
              )}
            </Button>

            {referralCode && (
              <p className="text-xs text-center text-muted-foreground mt-4">
                Code : <span className="font-mono text-foreground">{referralCode}</span>
              </p>
            )}
          </div>

          {/* Leaderboard */}
          {leaderboard.length > 0 && (
            <div className="rounded-2xl border border-primary/30 bg-card/60 backdrop-blur-md p-5 mt-4 shadow-[0_0_30px_rgba(139,92,246,0.15)]">
              <div className="flex items-center gap-2 mb-4">
                <Trophy size={16} className="text-primary" />
                <span className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                  Top parrains
                </span>
              </div>
              <div className="space-y-2">
                {leaderboard.map((entry, i) => {
                  const t = getTier(tierSteps, entry.count);
                  const isVipRow = t.label === "VIP";
                  const rankColors = [
                    "text-yellow-400",
                    "text-zinc-300",
                    "text-amber-600",
                  ];
                  const rankClass = rankColors[i] || "text-muted-foreground";
                  const initials = entry.username.slice(0, 2).toUpperCase();
                  return (
                    <div
                      key={`${i}-${entry.username}`}
                      className="flex items-center gap-3 rounded-xl bg-background/40 border border-primary/10 px-3 py-2.5"
                    >
                      <span className={`w-6 text-center font-bold text-sm ${rankClass}`}>
                        {i + 1}
                      </span>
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
                        </div>
                        <div
                          className={`text-[10px] uppercase tracking-wider font-bold ${
                            isVipRow ? "text-yellow-400" : "text-primary"
                          }`}
                        >
                          {t.label}
                        </div>
                      </div>
                      <div className="flex flex-col items-end shrink-0">
                        <span className="text-lg font-bold text-foreground leading-none">
                          {entry.count}
                        </span>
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
        </>
      ) : (
        <div className="rounded-xl border border-border bg-card/40 p-4 text-sm text-center text-muted-foreground">
          Connectez-vous pour obtenir votre lien de parrainage.
        </div>
      )}

      <Dialog open={myReferralsOpen} onOpenChange={setMyReferralsOpen}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users size={18} className="text-primary" />
              Mes parrainés ({myReferrals.length})
            </DialogTitle>
          </DialogHeader>

          {myReferralsLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Chargement…</div>
          ) : myReferrals.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Aucun utilisateur Telegram parrainé pour le moment.
            </div>
          ) : (
            <div className="space-y-2 mt-2">
              {myReferrals.map((r) => {
                const display =
                  r.username
                    ? `@${r.username}`
                    : [r.first_name, r.last_name].filter(Boolean).join(" ") || `ID ${r.chat_id}`;
                const initials = (r.first_name?.[0] || r.username?.[0] || "?").toUpperCase();
                return (
                  <div
                    key={r.chat_id}
                    className="flex items-center gap-3 rounded-xl bg-background/40 border border-primary/10 px-3 py-2.5"
                  >
                    {r.photo_url ? (
                      <img
                        src={r.photo_url}
                        alt={display}
                        className="w-10 h-10 rounded-full object-cover border border-primary/30 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary/30 to-secondary/30 border border-primary/30 flex items-center justify-center text-xs font-bold text-foreground shrink-0">
                        {initials}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-foreground truncate">
                        {display}
                      </div>
                      {r.referred_at && (
                        <div className="text-[10px] text-muted-foreground">
                          {new Date(r.referred_at).toLocaleDateString("fr-FR", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Popup tableau des paliers */}
      <Dialog open={tierDialogOpen} onOpenChange={setTierDialogOpen}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy size={18} className="text-primary" />
              Tableau des paliers
            </DialogTitle>
          </DialogHeader>

          <div className="mt-2 space-y-2">
            {tierSteps.map((step, i) => {
              const Icon = step.icon;
              const isReached = referralCount >= step.min;
              const isVipStep = step.label === "VIP";
              const isCurrent =
                isReached &&
                (i === tierSteps.length - 1 || referralCount < tierSteps[i + 1].min);
              return (
                <div
                  key={step.min}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 border ${
                    isCurrent
                      ? "bg-primary/10 border-primary/40"
                      : "bg-background/40 border-primary/10"
                  }`}
                >
                  <Icon
                    size={18}
                    className={`shrink-0 ${
                      isReached
                        ? isVipStep
                          ? "text-yellow-400"
                          : "text-primary"
                        : "text-muted-foreground/40"
                    }`}
                  />
                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-sm font-semibold ${
                        isReached
                          ? isVipStep
                            ? "text-yellow-400"
                            : "text-foreground"
                          : "text-muted-foreground/60"
                      }`}
                    >
                      {step.label}
                      {isCurrent && (
                        <span className="ml-2 text-[10px] uppercase tracking-wider text-primary font-bold">
                          Actuel
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {step.pointsReward > 0 && (
                      <div className="flex items-center gap-1 mr-2">
                        <Coins size={14} className={isReached ? "text-yellow-400" : "text-muted-foreground/40"} />
                        <span
                          className={`text-sm font-bold ${
                            isReached ? "text-yellow-400" : "text-muted-foreground/60"
                          }`}
                        >
                          {step.pointsReward}
                        </span>
                      </div>
                    )}
                    <Users size={14} className={isReached ? "text-primary" : "text-muted-foreground/40"} />
                    <span
                      className={`text-sm font-bold ${
                        isReached ? "text-foreground" : "text-muted-foreground/60"
                      }`}
                    >
                      {step.min}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 text-center text-xs text-muted-foreground">
            Vous avez <span className="text-foreground font-bold">{referralCount}</span> parrain
            {referralCount > 1 ? "s" : ""}
          </div>
        </DialogContent>
      </Dialog>
      </div>
    </>
  );
};

export default ReferralsPage;
