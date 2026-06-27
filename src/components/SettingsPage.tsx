import { useState, useRef } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useTelegram } from "@/hooks/useTelegram";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ArrowLeft, User, Shield, Hash, Lock, Eye, EyeOff, KeyRound, Send, Link2, Unlink, Pencil, Camera, Loader2, HardDrive, ChevronRight } from "lucide-react";
import StoragePage from "@/components/StoragePage";
import DiscordLinkWidget from "@/components/DiscordLinkWidget";
import ThemeSelector from "@/themes/ThemeSelector";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface SettingsPageProps {
  onBack: () => void;
}

const SettingsPage = ({ onBack }: SettingsPageProps) => {
  const { user, recover } = useAuth();
  const { user: tgUser, isTelegram, loading: tgLoading } = useTelegram();

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [seedPhrase, setSeedPhrase] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showSeed, setShowSeed] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tgBusy, setTgBusy] = useState(false);

  // Username change
  const [showUsernameDialog, setShowUsernameDialog] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [usernameSeed, setUsernameSeed] = useState("");
  const [usernamePassword, setUsernamePassword] = useState("");
  const [showUsernameSeed, setShowUsernameSeed] = useState(false);
  const [showUsernamePass, setShowUsernamePass] = useState(false);
  const [usernameLoading, setUsernameLoading] = useState(false);

  // Avatar
  const [avatarLoading, setAvatarLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showStorage, setShowStorage] = useState(false);
  if (!user) return null;

  if (showStorage) {
    return <StoragePage onBack={() => setShowStorage(false)} />;
  }


  const initials = user.username.slice(0, 2).toUpperCase();

  const infoItems = [
    { icon: Hash, label: "Identifiant", value: user.id.slice(0, 8) + "…" },
    { icon: Shield, label: "Grade", value: user.grade || "membre" },
  ];

  const handleChangePassword = async () => {
    if (!seedPhrase.trim()) {
      toast.error("Veuillez entrer votre phrase de récupération");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("Le mot de passe doit contenir au moins 8 caractères");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Les mots de passe ne correspondent pas");
      return;
    }

    setLoading(true);
    const result = await recover(seedPhrase, newPassword);
    setLoading(false);

    if (result.success) {
      toast.success("Mot de passe modifié avec succès");
      setSeedPhrase("");
      setNewPassword("");
      setConfirmPassword("");
      setShowPasswordForm(false);
    } else {
      toast.error(result.error || "Erreur lors de la modification");
    }
  };

  const handleChangeUsername = async () => {
    if (!usernameSeed.trim()) { toast.error("Veuillez entrer votre phrase de récupération"); return; }
    if (!usernamePassword.trim()) { toast.error("Veuillez entrer votre mot de passe actuel"); return; }
    if (!newUsername.trim() || newUsername.trim().length < 3) { toast.error("Le pseudo doit contenir au moins 3 caractères"); return; }
    if (newUsername.trim().toLowerCase() === user.username.toLowerCase()) { toast.error("C'est déjà votre pseudo actuel"); return; }
    setUsernameLoading(true);
    const result = await recover(usernameSeed, usernamePassword, newUsername.trim());
    setUsernameLoading(false);
    if (result.success) {
      toast.success("Pseudo modifié avec succès. Veuillez vous reconnecter.");
      setNewUsername(""); setUsernameSeed(""); setUsernamePassword("");
      setShowUsernameDialog(false);
      // Sessions invalidated by backend → force re-login
      localStorage.removeItem("plugs_market_token");
      localStorage.removeItem("plugs_market_user");
      setTimeout(() => window.location.reload(), 800);
    } else {
      toast.error(result.error || "Erreur lors de la modification");
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) { toast.error("Format non supporté (JPG, PNG, WebP)"); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error("Image trop volumineuse (max 2 Mo)"); return; }

    setAvatarLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const formData = new FormData();
    formData.append("session_token", token || "");
    formData.append("avatar", file);

    try {
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/auth-login`;
      const res = await fetch(url, {
        method: "POST",
        headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
        body: formData,
      });
      const data = await res.json();
      if (data?.success) {
        const updated = { ...user, avatar_url: data.avatar_url };
        localStorage.setItem("plugs_market_user", JSON.stringify(updated));
        toast.success("Avatar mis à jour");
        window.location.reload();
      } else {
        toast.error(data?.error || "Erreur lors de l'upload");
      }
    } catch {
      toast.error("Erreur réseau");
    }
    setAvatarLoading(false);
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <h2 className="font-display text-2xl font-bold neon-text">Paramètres</h2>
      </div>

      <div className="flex flex-col items-center gap-3 p-6 rounded-2xl bg-card card-neon-border mb-6">
        <div className="relative">
          <Avatar className="h-20 w-20 ring-2 ring-primary/30">
            {user.avatar_url && <AvatarImage src={user.avatar_url} alt={user.username} />}
            <AvatarFallback className="bg-primary/20 text-primary font-display text-xl font-bold">
              {initials}
            </AvatarFallback>
          </Avatar>
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={avatarLoading}
            className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg hover:opacity-90 transition-opacity"
            aria-label="Modifier l'avatar"
          >
            {avatarLoading ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleAvatarUpload}
          />
        </div>
        <p className="text-foreground font-semibold text-lg">{user.username}</p>
        <span className="px-3 py-0.5 rounded-full bg-primary/20 text-primary text-xs font-bold uppercase tracking-wide">
          {user.grade || "membre"}
        </span>
      </div>

      <div className="space-y-3 mb-6">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-1">
          Informations du compte
        </h3>

        {/* Username row with edit button */}
        <div className="flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border">
          <User className="text-primary shrink-0" size={20} />
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground">Nom d'utilisateur</p>
            <p className="text-foreground font-medium truncate">{user.username}</p>
          </div>
          <button
            onClick={() => { setNewUsername(""); setUsernameSeed(""); setUsernamePassword(""); setShowUsernameDialog(true); }}
            className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary hover:bg-primary/20 transition-colors shrink-0"
            aria-label="Modifier le pseudo"
          >
            <Pencil size={14} />
          </button>
        </div>

        {infoItems.map(({ icon: Icon, label, value }) => (
          <div
            key={label}
            className="flex items-center gap-4 p-4 rounded-xl bg-card card-neon-border"
          >
            <Icon className="text-primary shrink-0" size={20} />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-foreground font-medium truncate">{value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Seed phrase reminder */}
      <div className="p-4 rounded-xl bg-card card-neon-border mb-6">
        <div className="flex items-center gap-3 mb-2">
          <KeyRound className="text-primary shrink-0" size={20} />
          <h3 className="text-sm font-semibold text-foreground">Phrase de récupération</h3>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Votre phrase de récupération (16 mots) est le seul moyen de récupérer votre compte.
          Elle vous a été fournie lors de l'inscription. <strong className="text-foreground">Conservez-la précieusement</strong> — elle ne peut pas être réaffichée.
        </p>
      </div>

      {/* Change password section */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-1">
          Sécurité
        </h3>

        {!showPasswordForm ? (
          <Button
            variant="outline"
            className="w-full justify-start gap-3 h-auto p-4 rounded-xl"
            onClick={() => setShowPasswordForm(true)}
          >
            <Lock className="text-primary shrink-0" size={20} />
            <span className="text-foreground font-medium">Modifier le mot de passe</span>
          </Button>
        ) : (
          <div className="p-4 rounded-xl bg-card card-neon-border space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Lock className="text-primary" size={16} />
                Modifier le mot de passe
              </h4>
              <Button variant="ghost" size="sm" onClick={() => setShowPasswordForm(false)}>
                Annuler
              </Button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">
                  Phrase de récupération
                </label>
                <div className="relative">
                  <Input
                    type={showSeed ? "text" : "password"}
                    placeholder="Entrez vos 16 mots…"
                    value={seedPhrase}
                    onChange={(e) => setSeedPhrase(e.target.value)}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSeed(!showSeed)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showSeed ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs text-muted-foreground mb-1 block">
                  Nouveau mot de passe
                </label>
                <div className="relative">
                  <Input
                    type={showNewPass ? "text" : "password"}
                    placeholder="Min. 8 caractères"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass(!showNewPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showNewPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs text-muted-foreground mb-1 block">
                  Confirmer le mot de passe
                </label>
                <Input
                  type="password"
                  placeholder="Confirmez le mot de passe"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>

              <Button
                onClick={handleChangePassword}
                disabled={loading}
                className="w-full"
              >
                {loading ? "Modification…" : "Confirmer la modification"}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Apparence / Thème */}
      <div className="space-y-3 mt-6">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-1">
          Apparence
        </h3>
        <ThemeSelector />
      </div>

      {/* Data & storage section */}
      <div className="space-y-3 mt-6">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-1">
          Données et stockage
        </h3>
        <button
          onClick={() => setShowStorage(true)}
          className="w-full flex items-center gap-3 p-4 rounded-xl bg-card card-neon-border hover:bg-card/80 transition-colors text-left"
        >
          <HardDrive className="text-primary shrink-0" size={20} />
          <div className="flex-1 min-w-0">
            <p className="text-foreground font-medium">Stockage local</p>
            <p className="text-xs text-muted-foreground">Voir l'utilisation et vider le cache</p>
          </div>
          <ChevronRight className="text-muted-foreground shrink-0" size={18} />
        </button>
      </div>

      {/* Telegram linking section */}

      <div className="space-y-3 mt-6">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-1">
          Telegram
        </h3>

        <div className="p-4 rounded-xl bg-card card-neon-border space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center">
              <Send className="text-primary" size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-foreground font-semibold text-sm">Lier un compte Telegram</p>
              <p className="text-xs text-muted-foreground">
                {(user as any)?.telegram_id
                  ? `Telegram ID: ${(user as any).telegram_id}`
                  : "Associez votre profil Telegram pour recevoir des notifications"}
              </p>
            </div>
          </div>

          {!isTelegram && !tgLoading ? (
            <>
              <Button variant="outline" className="w-full gap-2" disabled>
                <Link2 size={14} />
                Lier mon compte Telegram
              </Button>
              <p className="text-xs text-center text-muted-foreground">
                Veuillez ouvrir ce site via la <strong className="text-foreground">Mini App Telegram</strong> pour lier votre compte.
              </p>
            </>
          ) : tgLoading ? (
            <p className="text-xs text-muted-foreground text-center">Chargement…</p>
          ) : tgUser ? (
            <>
              <div className="flex items-center gap-3 p-3 rounded-xl bg-background/40">
                {tgUser.photo_url ? (
                  <img src={tgUser.photo_url} alt="" className="w-9 h-9 rounded-full" />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-primary/30 flex items-center justify-center text-xs font-bold text-primary">
                    {tgUser.first_name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-foreground truncate">
                    {tgUser.username ? `@${tgUser.username}` : tgUser.first_name}
                  </p>
                  <p className="text-[10px] text-muted-foreground">ID: {tgUser.id}</p>
                </div>
              </div>

              {(user as any)?.telegram_id && Number((user as any).telegram_id) === Number(tgUser.id) ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full gap-2"
                  disabled={tgBusy}
                  onClick={async () => {
                    const token = localStorage.getItem("plugs_market_token");
                    if (!token) return;
                    setTgBusy(true);
                    try {
                      const { data } = await supabase.functions.invoke("auth-login", {
                        body: { action: "unlink_telegram", session_token: token },
                      });
                      if (data?.success) {
                        toast.success("Compte Telegram délié");
                        const { data: prof } = await supabase.functions.invoke("auth-login", {
                          body: { action: "get_profile", session_token: token },
                        });
                        if (prof?.success && prof.user) {
                          localStorage.setItem("plugs_market_user", JSON.stringify(prof.user));
                          window.location.reload();
                        }
                      } else {
                        toast.error(data?.error || "Erreur");
                      }
                    } catch { toast.error("Erreur"); }
                    finally { setTgBusy(false); }
                  }}
                >
                  <Unlink size={14} />
                  Délier le compte Telegram
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="w-full gap-2"
                  disabled={tgBusy}
                  onClick={async () => {
                    const token = localStorage.getItem("plugs_market_token");
                    if (!token) return;
                    setTgBusy(true);
                    try {
                      const initData = (window as any)?.Telegram?.WebApp?.initData || "";
                      if (!initData) { toast.error("Ouvrez l'app depuis Telegram pour vous lier"); setTgBusy(false); return; }
                      const { data } = await supabase.functions.invoke("auth-login", {
                        body: { action: "link_telegram", session_token: token, tg_init_data: initData },
                      });

                      if (data?.success) {
                        toast.success("Compte Telegram lié avec succès");
                        const { data: prof } = await supabase.functions.invoke("auth-login", {
                          body: { action: "get_profile", session_token: token },
                        });
                        if (prof?.success && prof.user) {
                          localStorage.setItem("plugs_market_user", JSON.stringify(prof.user));
                          window.location.reload();
                        }
                      } else {
                        toast.error(data?.error || "Erreur lors de la liaison");
                      }
                    } catch { toast.error("Erreur"); }
                    finally { setTgBusy(false); }
                  }}
                >
                  <Link2 size={14} />
                  {(user as any)?.telegram_id ? "Remplacer par ce profil" : "Lier ce profil Telegram"}
                </Button>
              )}
            </>
          ) : null}
        </div>
      </div>

      <DiscordLinkWidget />


      {/* Username change dialog */}
      <Dialog open={showUsernameDialog} onOpenChange={setShowUsernameDialog}>
        <DialogContent className="bg-card border-primary/20 max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-foreground font-display">Modifier le pseudo</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Nouveau pseudo</label>
              <Input
                placeholder="Min. 3 caractères"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Phrase de récupération</label>
              <div className="relative">
                <Input
                  type={showUsernameSeed ? "text" : "password"}
                  placeholder="Vos 16 mots…"
                  value={usernameSeed}
                  onChange={(e) => setUsernameSeed(e.target.value)}
                  className="pr-10"
                />
                <button type="button" onClick={() => setShowUsernameSeed(!showUsernameSeed)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showUsernameSeed ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Mot de passe actuel</label>
              <div className="relative">
                <Input
                  type={showUsernamePass ? "text" : "password"}
                  placeholder="Votre mot de passe"
                  value={usernamePassword}
                  onChange={(e) => setUsernamePassword(e.target.value)}
                  className="pr-10"
                />
                <button type="button" onClick={() => setShowUsernamePass(!showUsernamePass)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showUsernamePass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              ⚠️ Pour des raisons de sécurité, vos sessions actives seront déconnectées après modification.
            </p>
            <Button onClick={handleChangeUsername} disabled={usernameLoading} className="w-full">
              {usernameLoading ? "Modification…" : "Confirmer"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SettingsPage;
