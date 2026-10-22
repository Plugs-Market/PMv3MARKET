import { useState, useEffect } from "react";
import BubblesPageHeader from "@/themes/bubbles/pages/BubblesPageHeader";
import { useAuth } from "@/hooks/useAuth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { User, LogIn, UserPlus, Settings, Euro, ShoppingBag, Plus, LogOut, Users, Coins, Gift, History, Gamepad2, MessageCircle } from "lucide-react";
import { useTgSupportInbox } from "@/components/TelegramSupportInbox";
import { useNavigate } from "@/lib/router-compat";
import AuthModal from "@/components/AuthModal";
import SettingsPage from "@/components/SettingsPage";
import ReferralsPage from "@/pages/ReferralsPage";
import GamesPage from "@/pages/GamesPage";
import UserOrders from "@/components/UserOrders";
import RechargeDialog from "@/components/RechargeDialog";
import PointsHistoryDialog from "@/components/PointsHistoryDialog";
import TelegramSignupCredentialsDialog, { type TelegramCredentials } from "@/components/TelegramSignupCredentialsDialog";
import WelcomeTasksCard from "@/components/WelcomeTasksCard";
import TelegramHomeScreenCard from "@/components/TelegramHomeScreenCard";



import { useTelegram } from "@/hooks/useTelegram";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { invokeAuthProvidersStatus, invokeAuthCheckTelegramLinked } from "@/lib/auth/auth-client";

import { scrollToPageTop } from "@/lib/scroll";
import { giftsAction } from "@/lib/gifts/gifts.functions";
import { useQuery } from "@tanstack/react-query";
import { rocketGameQuery } from "@/lib/publicQueries";

interface ProfileSectionProps {
  initialShowOrders?: boolean;
  onOrdersShown?: () => void;
  initialTicketOrderId?: string | null;
  onTicketShown?: () => void;
  initialShowReferrals?: boolean;
  initialShowGames?: boolean;
  bubbles?: boolean;
}

const ProfileSection = ({ initialShowOrders, onOrdersShown, initialTicketOrderId, onTicketShown, initialShowReferrals, initialShowGames, bubbles = false }: ProfileSectionProps) => {
  const { user: appUser, loading: authLoading, logout, loginTelegram, refreshUser } = useAuth();
  const { data: tgInbox } = useTgSupportInbox(!!appUser);
  const tgInboxCount = ((tgInbox as any)?.conversations || []).length;
  const tgUnread = (tgInbox as any)?.unread_total || 0;
  const [cryptoRates, setCryptoRates] = useState<Partial<Record<"btc" | "ltc" | "eth" | "ton", number>>>({});
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { fetchCryptoEurRates } = await import("@/lib/commerce/commerce-public.functions");
        const rates = await fetchCryptoEurRates();
        if (!cancelled && rates && typeof rates === "object") setCryptoRates(rates);
      } catch {
        /* taux indisponibles : on n'affiche rien */
      }
    })();
    return () => { cancelled = true; };
  }, []);
  const navigate = useNavigate();
  const [authOpen, setAuthOpen] = useState(false);
  const [authView, setAuthView] = useState<"login" | "register">("login");
  const [showSettings, setShowSettings] = useState(false);
  const [showReferrals, setShowReferrals] = useState(!!initialShowReferrals);
  const [showGames, setShowGames] = useState(!!initialShowGames);
  // Bouton « Profil » de la barre de menu touché en haut d'une sous-page : retour au Profil.
  useEffect(() => {
    const reset = () => {
      setShowSettings(false); setShowOrders(false); setShowReferrals(false); setShowGames(false);
    };
    window.addEventListener("pm:profile-home", reset);
    return () => window.removeEventListener("pm:profile-home", reset);
  }, []);
  const [showOrders, setShowOrders] = useState(initialShowOrders ?? !!initialTicketOrderId);
  const [showRecharge, setShowRecharge] = useState(false);
  const [tgBusy, setTgBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tgCredentials, setTgCredentials] = useState<TelegramCredentials | null>(null);
  const [telegramLinked, setTelegramLinked] = useState<boolean | null>(null);

  const { isTelegram: inTelegramWebApp, user: tgWebAppUser } = useTelegram();
  const { data: rocketGame } = useQuery(rocketGameQuery());
  const [providers, setProviders] = useState<{ telegram_enabled: boolean; discord_login_enabled: boolean }>({
    telegram_enabled: true,
    discord_login_enabled: true,
  });
  const [pendingRewards, setPendingRewards] = useState<{ id: string; label: string; points: number; order_id?: string | null; created_at?: string }[]>([]);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const loadRewards = async () => {
    if (!appUser) { setPendingRewards([]); return; }
    const token = localStorage.getItem("plugs_market_token");
    if (!token) { setPendingRewards([]); return; }
    try {
      const data = await giftsAction({ data: { action: "rewards_pending", session_token: token } });
      if (data?.success) setPendingRewards(data.rewards || []);
    } catch { /* ignore */ }
  };

  useEffect(() => { loadRewards(); /* eslint-disable-next-line */ }, [appUser?.id]);

  const handleClaimReward = async (id: string) => {
    setClaimingId(id);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const data = await giftsAction({ data: { action: "rewards_claim", session_token: token, reward_id: id } });
      if (!data?.success) throw new Error(data?.error || "Erreur");
      toast.success(`+${data.claimed_points} points crédités`);
      await Promise.all([refreshUser(), loadRewards()]);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setClaimingId(null);
    }
  };


  useEffect(() => {
    refreshUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await invokeAuthProvidersStatus();
        if (cancelled) return;
        if (error || !data) {
          // Fallback (remix où l'edge function n'est pas encore déployée après sync GitHub) :
          // on affiche les deux boutons pour ne pas bloquer la connexion. Les boutons restent
          // inoffensifs si rien n'est configuré côté admin (le flux échouera proprement).
          setProviders({ telegram_enabled: true, discord_login_enabled: true });
          return;
        }
        setProviders({
          telegram_enabled: !!(data as any)?.telegram_enabled,
          discord_login_enabled: !!(data as any)?.discord_login_enabled,
        });
      } catch {
        if (!cancelled) setProviders({ telegram_enabled: true, discord_login_enabled: true });
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!inTelegramWebApp || !tgWebAppUser) {
      setTelegramLinked(null);
      return;
    }
    const initData = (window as any)?.Telegram?.WebApp?.initData || "";
    if (!initData) return;
    let cancelled = false;
    invokeAuthCheckTelegramLinked({ body: { tg_init_data: initData } })
      .then(({ data }) => {
        if (cancelled) return;
        setTelegramLinked(!!data?.linked);
      })
      .catch(() => { if (!cancelled) setTelegramLinked(null); });
    return () => { cancelled = true; };
  }, [inTelegramWebApp, tgWebAppUser]);

  useEffect(() => {
    if (initialShowOrders || initialTicketOrderId) {
      setShowOrders(true);
      onOrdersShown?.();
      // Deep-link depuis une notification Telegram : si personne n'est connecté,
      // on ouvre directement la connexion et on garde le ticket en attente.
      if (!authLoading && !appUser && initialTicketOrderId) {
        setAuthView("login");
        setAuthOpen(true);
        toast.info("Connectez-vous pour accéder à ce ticket support");
      }
    }
  }, [initialShowOrders, initialTicketOrderId, authLoading, appUser]);



  if (showOrders && appUser) {
    return <UserOrders onBack={() => setShowOrders(false)} initialTicketOrderId={initialTicketOrderId || null} onTicketShown={onTicketShown} />;
  }

  if (showGames && appUser) {
    return <GamesPage onBack={() => { setShowGames(false); navigate("/?tab=contact", { replace: true }); }} />;
  }

  if (showReferrals && appUser) {
    return <ReferralsPage onBack={() => setShowReferrals(false)} />;
  }

  if (showSettings && appUser) {
    return <SettingsPage onBack={() => setShowSettings(false)} />;
  }

  if (authLoading) {
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        {bubbles ? <div className="mb-8"><BubblesPageHeader title="Mon Profil" inline /></div> : <h2 className="font-display text-2xl font-bold neon-text mb-8">Mon Profil</h2>}
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      </div>
    );
  }

  if (!appUser) {
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        {bubbles ? <div className="mb-8"><BubblesPageHeader title="Mon Profil" inline /></div> : <h2 className="font-display text-2xl font-bold neon-text mb-8">Mon Profil</h2>}
        <div className="flex flex-col items-center gap-6 py-12">
          <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center">
            <User className="text-muted-foreground" size={36} />
          </div>
          <p className="text-muted-foreground text-center text-sm">
            Connectez-vous pour accéder à votre profil
          </p>
          <div className="flex flex-col gap-3 w-full max-w-xs">
            <div className="flex gap-3">
              <Button
                className="flex-1 gap-2"
                variant="default"
                onClick={() => { setAuthView("login"); setAuthOpen(true); }}
              >
                <LogIn size={18} />
                Connexion
              </Button>
              <Button
                className="flex-1 gap-2"
                variant="outline"
                onClick={() => { setAuthView("register"); setAuthOpen(true); }}
              >
                <UserPlus size={18} />
                Inscription
              </Button>
            </div>
            {!inTelegramWebApp && providers?.discord_login_enabled && (
              <button
                onClick={() => {
                  window.location.href = "/api/public/discord-verify?action=login_start";
                }}
                className="w-full flex items-center justify-center gap-2 h-10 rounded-md font-medium text-white bg-[#5865F2] hover:bg-[#4752C4] transition-colors"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M20.317 4.369A19.79 19.79 0 0 0 16.558 3a.075.075 0 0 0-.079.037c-.34.6-.717 1.382-.98 1.996a18.27 18.27 0 0 0-5.487 0 12.55 12.55 0 0 0-.997-1.996.077.077 0 0 0-.079-.037c-1.36.235-2.66.65-3.76 1.369a.07.07 0 0 0-.032.027C2.063 8.046 1.4 11.605 1.71 15.122a.083.083 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.029.077.077 0 0 0 .084-.027c.462-.63.873-1.295 1.226-1.994a.076.076 0 0 0-.041-.105 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .077-.01c3.927 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.009c.12.099.246.198.373.292a.077.077 0 0 1-.006.128 12.3 12.3 0 0 1-1.873.891.077.077 0 0 0-.04.106c.36.699.772 1.363 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-4.066-.838-7.595-3.548-10.726a.06.06 0 0 0-.031-.028zM8.02 13.331c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.974 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
                </svg>
                Continuer avec Discord
              </button>
            )}
            {providers?.telegram_enabled && (
              <button
                disabled={tgBusy || (inTelegramWebApp && !tgWebAppUser)}
                onClick={async () => {
                  if (!inTelegramWebApp) {
                    window.location.href = "/api/public/telegram-start-redirect";
                    return;
                  }
                  setTgBusy(true);
                  try {
                    const res = await loginTelegram();
                    if (!res.success) {
                      toast.error(res.error || "Connexion Telegram impossible");
                    } else if (res.created && res.credentials) {
                      setTgCredentials(res.credentials);
                      toast.success("Compte créé et connecté via Telegram");
                    } else {
                      toast.success("Connecté via Telegram");
                    }

                  } finally {
                    setTgBusy(false);
                  }
                }}
                className="w-full flex items-center justify-center gap-2 h-10 rounded-md font-medium text-white bg-[#229ED9] hover:bg-[#1c8bbf] transition-colors disabled:opacity-60"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/>
                </svg>
                {inTelegramWebApp && tgWebAppUser
                  ? telegramLinked === true
                    ? "Connexion avec Telegram"
                    : telegramLinked === false
                      ? "Inscription avec Telegram"
                      : "Continuer avec Telegram"
                  : "Continuer avec Telegram"}
              </button>
            )}


          </div>
        </div>
        <AuthModal open={authOpen} onOpenChange={setAuthOpen} defaultView={authView} />
        <TelegramSignupCredentialsDialog credentials={tgCredentials} onClose={() => setTgCredentials(null)} />

      </div>
    );
  }

  const displayName = appUser.username;
  const initials = appUser.username.slice(0, 2).toUpperCase();

  const openPanel = (action: () => void) => {
    action();
    scrollToPageTop();
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        {bubbles ? <BubblesPageHeader title="Mon Profil" inline /> : <h2 className="font-display text-2xl font-bold neon-text">Mon Profil</h2>}
        <button
          onClick={logout}
          className="flex items-center gap-1.5 text-sm text-destructive hover:underline"
        >
          <LogOut size={16} />
          Déconnexion
        </button>
      </div>
      <div className="flex items-center gap-4 p-5 rounded-2xl bg-card card-neon-border mb-4">
        <Avatar className="h-16 w-16 ring-2 ring-primary/30">
          {appUser.avatar_url && <AvatarImage src={appUser.avatar_url} alt={displayName} />}
          <AvatarFallback className="bg-primary/20 text-primary font-display text-lg font-bold">
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <p className="text-foreground font-semibold text-lg truncate">{displayName}</p>
          <span className="inline-block mt-1 px-3 py-0.5 rounded-full bg-primary/20 text-primary text-xs font-bold uppercase tracking-wide">
            {appUser.grade || "membre"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {null}

          <button
            onClick={() => openPanel(() => setShowSettings(true))}
            aria-label="Paramètres"
            className="shrink-0 h-11 w-11 rounded-full flex items-center justify-center bg-primary/10 border border-primary/30 text-primary hover:neon-glow transition-shadow"
          >
            <Settings size={20} />
          </button>
        </div>
      </div>
      <WelcomeTasksCard onOpenSettings={() => openPanel(() => setShowSettings(true))} />
      <TelegramHomeScreenCard />
      <div className="p-4 rounded-2xl bg-card card-neon-border mb-3">

        <div className="flex items-center gap-3">
          <Euro className="text-green-400" size={22} />
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">Solde EUR</p>
            <p className="text-xl font-bold text-foreground">{(appUser.balance_eur ?? 0).toFixed(2)} €</p>
          </div>
          <Button size="sm" className="gap-1" onClick={() => setShowRecharge(true)}>
            <Plus size={14} />
            Recharger
          </Button>
        </div>
        {(["btc", "eth", "ltc", "ton"] as const).some((c) => (cryptoRates[c] ?? 0) > 0) && (
          <div className="mt-3 pt-3 border-t border-border/40 grid grid-cols-2 gap-2">
            {(["btc", "eth", "ltc", "ton"] as const).map((code) => {
              const rate = cryptoRates[code] ?? 0;
              if (rate <= 0) return null;
              const amount = (appUser.balance_eur ?? 0) / rate;
              const meta = {
                btc: { label: "Bitcoin", symbol: "BTC", decimals: 8, color: "#F7931A", glyph: "₿" },
                eth: { label: "Ethereum", symbol: "ETH", decimals: 6, color: "#627EEA", glyph: "Ξ" },
                ltc: { label: "Litecoin", symbol: "LTC", decimals: 6, color: "#345D9D", glyph: "Ł" },
                ton: { label: "Toncoin", symbol: "TON", decimals: 4, color: "#229ED9", glyph: "◆" },
              }[code];
              return (
                <div key={code} className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold text-white shrink-0"
                      style={{ backgroundColor: meta.color }}
                    >
                      {meta.glyph}
                    </span>
                    {meta.label}
                  </p>
                  <p className="text-sm font-semibold text-foreground truncate">
                    {amount.toLocaleString("fr-FR", { minimumFractionDigits: meta.decimals, maximumFractionDigits: meta.decimals })} {meta.symbol}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="p-4 rounded-2xl bg-card card-neon-border mb-6 space-y-3">
        <div className="flex items-center gap-3">
          <Coins className="text-primary" size={22} />
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">Solde Points</p>
            <p className="text-xl font-bold text-foreground">{(appUser.points_balance ?? 0).toLocaleString("fr-FR")} pts</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            onClick={() => setHistoryOpen(true)}
            aria-label="Historique des points"
            title="Historique des points"
          >
            <History size={18} className="text-primary" />
          </Button>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => navigate("/gifts")}>
            <Gift size={14} />
            Gifts
          </Button>
        </div>
        {pendingRewards.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-border/40">
            {pendingRewards.map((r) => (
              <div key={r.id} className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-muted-foreground truncate">{r.label}</p>
                  {r.order_id && (
                    <p className="text-[10px] text-muted-foreground/70 truncate">
                      Commande #{r.order_id.slice(0, 8)}
                      {r.created_at ? ` • ${new Date(r.created_at).toLocaleDateString("fr-FR")}` : ""}
                    </p>
                  )}
                  <p className="text-sm font-semibold text-primary">+{r.points.toLocaleString("fr-FR")} pts</p>
                </div>
                <Button
                  size="sm"
                  className="gap-1"
                  onClick={() => handleClaimReward(r.id)}
                  disabled={claimingId === r.id}
                >
                  {claimingId === r.id ? "..." : "Récupérer"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <RechargeDialog open={showRecharge} onOpenChange={setShowRecharge} />
      <div className="space-y-2">
        <button
            onClick={() => openPanel(() => setShowOrders(true))}
          className="w-full flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow text-left"
        >
          <ShoppingBag className="text-primary" size={20} />
          <span className="text-foreground font-medium">Commandes</span>
        </button>
        <button
          onClick={() => openPanel(() => setShowReferrals(true))}
          className="w-full flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow text-left"
        >
          <Users className="text-primary" size={20} />
          <span className="text-foreground font-medium">Parrainages</span>
        </button>
        <button
          onClick={() => openPanel(() => { setShowGames(true); navigate("/?tab=contact&panel=games", { replace: true }); })}
          className="w-full flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow text-left"
        >
          <Gamepad2 className="text-primary" size={20} />
          <span className="text-foreground font-medium">Mini-jeux</span>
        </button>
        {tgInboxCount > 0 && (
          <button
            onClick={() => navigate("/support-telegram")}
            className="w-full flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow text-left"
          >
            <MessageCircle className="text-primary" size={20} />
            <span className="text-foreground font-medium flex-1">Support Telegram</span>
            {tgUnread > 0 && (
              <span className="text-xs bg-primary text-primary-foreground rounded-full px-2 py-0.5">{tgUnread}</span>
            )}
          </button>
        )}
      </div>

      <PointsHistoryDialog open={historyOpen} onOpenChange={setHistoryOpen} />
      <TelegramSignupCredentialsDialog credentials={tgCredentials} onClose={() => setTgCredentials(null)} />

    </div>
  );
};

export default ProfileSection;
