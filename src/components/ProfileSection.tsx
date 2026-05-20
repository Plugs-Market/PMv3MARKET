import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { User, LogIn, UserPlus, Settings, LogOut, Shield, Euro, ShoppingBag, Plus, Dices } from "lucide-react";
import { useNavigate } from "react-router-dom";
import AuthModal from "@/components/AuthModal";
import AdminPanel from "@/components/AdminPanel";
import SettingsPage from "@/components/SettingsPage";
import UserOrders from "@/components/UserOrders";
import RechargeDialog from "@/components/RechargeDialog";
import TelegramLinkWidget from "@/components/TelegramLinkWidget";
import CasinoSlotMachine from "@/components/CasinoSlotMachine";
import { scrollToPageTop } from "@/lib/scroll";

interface ProfileSectionProps {
  showAdminPanel?: boolean;
  onAdminBack?: () => void;
  onOpenAdmin?: () => void;
  initialShowOrders?: boolean;
  onOrdersShown?: () => void;
  initialTicketOrderId?: string | null;
  onTicketShown?: () => void;
}

const ProfileSection = ({ showAdminPanel, onAdminBack, onOpenAdmin, initialShowOrders, onOrdersShown, initialTicketOrderId, onTicketShown }: ProfileSectionProps) => {
  const { user: appUser, loading: authLoading, logout } = useAuth();
  const navigate = useNavigate();
  const [authOpen, setAuthOpen] = useState(false);
  const [authView, setAuthView] = useState<"login" | "register">("login");
  const [showSettings, setShowSettings] = useState(false);
  const [showOrders, setShowOrders] = useState(initialShowOrders ?? !!initialTicketOrderId);
  const [showRecharge, setShowRecharge] = useState(false);
  const [showCasino, setShowCasino] = useState(false);

  useEffect(() => {
    if (initialShowOrders || initialTicketOrderId) {
      setShowOrders(true);
      onOrdersShown?.();
    }
  }, [initialShowOrders, initialTicketOrderId]);

  if (showAdminPanel && (appUser?.grade === "Admin") && onAdminBack) {
    return <AdminPanel onBack={onAdminBack} />;
  }

  if (showCasino && appUser) {
    return <CasinoSlotMachine onBack={() => setShowCasino(false)} />;
  }

  if (showOrders && appUser) {
    return <UserOrders onBack={() => setShowOrders(false)} initialTicketOrderId={initialTicketOrderId || null} onTicketShown={onTicketShown} />;
  }

  if (showSettings && appUser) {
    return <SettingsPage onBack={() => setShowSettings(false)} />;
  }

  if (authLoading) {
    return (
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        <h2 className="font-display text-2xl font-bold neon-text mb-8">Mon Profil</h2>
        <p className="text-muted-foreground text-center py-12">Chargement...</p>
      </div>
    );
  }

  if (!appUser) {
    return (
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        <h2 className="font-display text-2xl font-bold neon-text mb-8">Mon Profil</h2>
        <div className="flex flex-col items-center gap-6 py-12">
          <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center">
            <User className="text-muted-foreground" size={36} />
          </div>
          <p className="text-muted-foreground text-center text-sm">
            Connectez-vous pour accéder à votre profil
          </p>
          <div className="flex gap-3 w-full max-w-xs">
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
        </div>
        <AuthModal open={authOpen} onOpenChange={setAuthOpen} defaultView={authView} />
      </div>
    );
  }

  const displayName = appUser.username;
  const initials = appUser.username.slice(0, 2).toUpperCase();
  const isAdmin = appUser.grade === "Admin";

  const openPanel = (action: () => void) => {
    action();
    scrollToPageTop();
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <h2 className="font-display text-2xl font-bold neon-text mb-6">Mon Profil</h2>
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
      </div>
      <div className="flex items-center gap-3 p-4 rounded-2xl bg-card card-neon-border mb-6">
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
      <RechargeDialog open={showRecharge} onOpenChange={setShowRecharge} />
      <TelegramLinkWidget />
      <div className="space-y-2">
        {isAdmin && (
          <button
            onClick={onOpenAdmin}
            className="w-full flex items-center gap-4 p-4 rounded-xl bg-primary/10 card-neon-border hover:neon-glow transition-shadow text-left border-primary/30"
          >
            <Shield className="text-primary" size={20} />
            <span className="text-primary font-semibold">Panel Admin</span>
          </button>
        )}
        <button
            onClick={() => openPanel(() => setShowOrders(true))}
          className="w-full flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow text-left"
        >
          <ShoppingBag className="text-primary" size={20} />
          <span className="text-foreground font-medium">Commandes</span>
        </button>
        <button
            onClick={() => openPanel(() => setShowCasino(true))}
          className="w-full flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow text-left"
        >
          <Dices className="text-primary" size={20} />
          <span className="text-foreground font-medium">Casino 🎰</span>
        </button>
        <button
            onClick={() => openPanel(() => setShowSettings(true))}
          className="w-full flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:neon-glow transition-shadow text-left"
        >
          <Settings className="text-primary" size={20} />
          <span className="text-foreground font-medium">Paramètres</span>
        </button>
        <button
          onClick={logout}
          className="w-full flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border hover:border-destructive/50 transition-all text-left"
        >
          <LogOut className="text-destructive" size={20} />
          <span className="text-destructive font-medium">Déconnexion</span>
        </button>
      </div>
    </div>
  );
};

export default ProfileSection;
