import { useState, useEffect } from "react";
import { ArrowLeft, Settings, Link, Unlink, RefreshCw, CheckCircle, XCircle, Send, Bot, BookOpen, UserCircle2, Save, Headphones } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getAdminFunctionErrorMessage } from "@/lib/adminFunctionErrors";


interface AdminTelegramConfigProps {
  onBack: () => void;}

const AdminTelegramConfig = ({ onBack }: AdminTelegramConfigProps) => {
  const [botToken, setBotToken] = useState("");
  const [backupBotToken, setBackupBotToken] = useState("");
  const [hasBackup, setHasBackup] = useState(false);
  const [supportBotToken, setSupportBotToken] = useState("");
  const [supportBotUsername, setSupportBotUsername] = useState("");
  const [hasSupport, setHasSupport] = useState(false);
  const [supportEnabled, setSupportEnabled] = useState(false);
  const [supportLoading, setSupportLoading] = useState(false);
  const [loading, setLoading] = useState(false);

  const [backupLoading, setBackupLoading] = useState(false);
  const [testLoading, setTestLoading] = useState(false);
  const [botInfo, setBotInfo] = useState<{ username: string; first_name: string } | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [adminTelegramId, setAdminTelegramId] = useState<string>("");
  const [adminUsername, setAdminUsername] = useState<string>("");
  const [savingAdminId, setSavingAdminId] = useState(false);
  const sessionToken = localStorage.getItem("plugs_market_token");

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    try {
      const [cfgRes, adminRes] = await Promise.all([
        supabase.functions.invoke("admin-telegram", {
          body: { action: "get_config", session_token: sessionToken },
        }),
        supabase.functions.invoke("admin-telegram", {
          body: { action: "get_admin_telegram_id", session_token: sessionToken },
        }),
      ]);
      if (cfgRes.data?.config) {
        if (cfgRes.data.config.bot_username) {
          setBotInfo({ username: cfgRes.data.config.bot_username, first_name: cfgRes.data.config.bot_name || "" });
          setIsConnected(cfgRes.data.config.is_connected);
        }
        if (cfgRes.data.config.bot_token_masked) setBotToken(cfgRes.data.config.bot_token_masked);
        if (cfgRes.data.config.backup_bot_token_masked) {
          setBackupBotToken(cfgRes.data.config.backup_bot_token_masked);
          setHasBackup(true);
        }
        if (cfgRes.data.config.support_bot_token_masked) {
          setSupportBotToken(cfgRes.data.config.support_bot_token_masked);
          setHasSupport(true);
        }
        setSupportBotUsername(cfgRes.data.config.support_bot_username || "");
        setSupportEnabled(!!cfgRes.data.config.support_bot_enabled);
      }

      if (adminRes.data?.success) {
        setAdminTelegramId(adminRes.data.telegram_id ? String(adminRes.data.telegram_id) : "");
        setAdminUsername(adminRes.data.admin_username || "");
      }
    } catch {}
  };

  const handleSaveToken = async () => {
    if (!botToken.trim() || botToken.includes("•")) {
      toast.error("Entrez un token de bot valide");
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "save_token", session_token: sessionToken, bot_token: botToken.trim() },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur sauvegarde token");
      if (message) { toast.error(message); return; }
      if (data?.bot_info) {
        setBotInfo(data.bot_info);
        setIsConnected(true);
        setBotToken("•".repeat(20) + botToken.slice(-4));
        toast.success(`Bot @${data.bot_info.username} connecté !`);
      }
    } catch { toast.error("Erreur de connexion"); }
    finally { setLoading(false); }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "disconnect", session_token: sessionToken },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur déconnexion");
      if (message) { toast.error(message); return; }
      setBotInfo(null);
      setIsConnected(false);
      setBotToken("");
      toast.success("Bot déconnecté");
    } catch { toast.error("Erreur"); }
    finally { setLoading(false); }
  };

  const handleSaveBackupToken = async () => {
    if (!backupBotToken.trim() || backupBotToken.includes("•")) {
      toast.error("Entrez un token de secours valide");
      return;
    }
    setBackupLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "save_backup_token", session_token: sessionToken, bot_token: backupBotToken.trim() },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur sauvegarde token secours");
      if (message) { toast.error(message); return; }
      setBackupBotToken("•".repeat(20) + backupBotToken.slice(-4));
      setHasBackup(true);
      toast.success(
        data?.backup_bot_info?.username
          ? `Token de secours enregistré (@${data.backup_bot_info.username})`
          : "Token de secours enregistré"
      );
    } catch { toast.error("Erreur de connexion"); }
    finally { setBackupLoading(false); }
  };

  const handleClearBackupToken = async () => {
    setBackupLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "clear_backup_token", session_token: sessionToken },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur suppression token secours");
      if (message) { toast.error(message); return; }
      setBackupBotToken("");
      setHasBackup(false);
      toast.success("Token de secours supprimé");
    } catch { toast.error("Erreur"); }
    finally { setBackupLoading(false); }
  };

  const callSupport = async (action: string, payload: Record<string, unknown> = {}, fallback = "Erreur") => {
    const { data, error } = await supabase.functions.invoke("admin-telegram", {
      body: { action, session_token: sessionToken, ...payload },
    });
    const message = await getAdminFunctionErrorMessage(data, error, fallback);
    if (message) throw new Error(message);
    return data;
  };

  const handleSaveSupportToken = async () => {
    if (!supportBotToken.trim() || supportBotToken.includes("•")) {
      toast.error("Entrez un token support valide");
      return;
    }
    setSupportLoading(true);
    try {
      const data = await callSupport(
        "save_support_token",
        { bot_token: supportBotToken.trim() },
        "Erreur sauvegarde token support",
      );
      setSupportBotToken("•".repeat(20) + supportBotToken.trim().slice(-4));
      setSupportBotUsername(data?.support_bot_info?.username || "");
      setHasSupport(true);
      toast.success(
        data?.support_bot_info?.username
          ? `Bot support @${data.support_bot_info.username} enregistré`
          : "Token support enregistré",
      );
      if (data?.webhook_error) toast.warning(`Webhook : ${data.webhook_error}`);
    } catch (e: any) {
      toast.error(e?.message || "Erreur de connexion");
    } finally {
      setSupportLoading(false);
    }
  };

  const handleClearSupportToken = async () => {
    setSupportLoading(true);
    try {
      await callSupport("clear_support_token", {}, "Erreur suppression token support");
      setSupportBotToken("");
      setSupportBotUsername("");
      setHasSupport(false);
      setSupportEnabled(false);
      toast.success("Bot support supprimé");
    } catch (e: any) {
      toast.error(e?.message || "Erreur");
    } finally {
      setSupportLoading(false);
    }
  };

  const handleToggleSupport = async (enabled: boolean) => {
    setSupportLoading(true);
    try {
      await callSupport("set_support_enabled", { enabled }, "Erreur activation");
      setSupportEnabled(enabled);
      toast.success(enabled ? "Mode secrétariat activé" : "Mode secrétariat désactivé");
    } catch (e: any) {
      toast.error(e?.message || "Erreur");
    } finally {
      setSupportLoading(false);
    }
  };

  const handleTestSupportBot = async () => {
    setSupportLoading(true);
    try {
      const data = await callSupport("test_support_bot", {}, "Le bot support ne répond pas");
      const err = data?.webhook?.last_error_message;
      toast.success(
        `@${data?.bot?.username} OK${err ? ` — dernier incident webhook : ${err}` : " — webhook actif"}`,
      );
    } catch (e: any) {
      toast.error(e?.message || "Erreur de test");
    } finally {
      setSupportLoading(false);
    }
  };



  const handleTestBot = async () => {
    setTestLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "test_bot", session_token: sessionToken },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Le bot ne répond pas");
      if (message) { toast.error(message); return; }
      toast.success("Le bot fonctionne correctement !");
    } catch { toast.error("Erreur de test"); }
    finally { setTestLoading(false); }
  };

  const handleSaveAdminTelegramId = async () => {
    const trimmed = adminTelegramId.trim();
    if (trimmed && !/^\d{4,15}$/.test(trimmed)) {
      toast.error("Telegram ID invalide (chiffres uniquement)");
      return;
    }
    setSavingAdminId(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: {
          action: "set_admin_telegram_id",
          session_token: sessionToken,
          telegram_id: trimmed === "" ? null : Number(trimmed),
        },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur sauvegarde");
      if (message) {
        toast.error(message);
        return;
      }
      toast.success(trimmed ? "Telegram ID admin lié ✅" : "Liaison supprimée");
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setSavingAdminId(false);
    }
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Settings className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Configuration</h2>
      </div>

      {/* Status */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            {isConnected ? <CheckCircle size={18} className="text-green-400" /> : <XCircle size={18} className="text-muted-foreground" />}
            Statut de connexion
          </CardTitle>
          <CardDescription>
            {isConnected && botInfo ? `Connecté à @${botInfo.username}` : "Aucun bot connecté"}
          </CardDescription>
        </CardHeader>
      </Card>

      {/* Token */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Token du Bot</CardTitle>
          <CardDescription>
            {false ? "Configuration actuelle du bot Telegram" : (
              <>Obtenez votre token depuis{" "}
              <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">@BotFather</a>
              </>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="bot-token">Token</Label>
            <Input id="bot-token" type="password" placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz" value={botToken} onChange={(e) => setBotToken(e.target.value)} className="font-mono text-xs" />
          </div>
          
            <div className="flex gap-2">
              <Button onClick={handleSaveToken} disabled={loading || !botToken.trim()} className="flex-1">
                {loading ? <RefreshCw size={16} className="animate-spin" /> : <Link size={16} />}
                {isConnected ? "Mettre à jour" : "Connecter"}
              </Button>
              {isConnected && (
                <Button variant="destructive" onClick={handleDisconnect} disabled={loading}>
                  <Unlink size={16} /> Déconnecter
                </Button>
              )}
            </div>
        </CardContent>
      </Card>

      {/* Backup Token */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Token de secours</CardTitle>
          <CardDescription>
            Stockez un 2ème token (créé via @BotFather) pour dupliquer rapidement le bot. Ce token est conservé chiffré ; il n'est pas utilisé tant que vous ne le copiez pas dans le champ « Token » principal.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="backup-bot-token">Token de secours</Label>
            <Input
              id="backup-bot-token"
              type="password"
              placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
              value={backupBotToken}
              onChange={(e) => setBackupBotToken(e.target.value)}
              className="font-mono text-xs"
            />
          </div>
          <div className="flex gap-2">
            <Button
              onClick={handleSaveBackupToken}
              disabled={backupLoading || !backupBotToken.trim() || backupBotToken.includes("•")}
              className="flex-1"
              variant="secondary"
            >
              {backupLoading ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
              {hasBackup ? "Mettre à jour" : "Enregistrer"}
            </Button>
            {hasBackup && (
              <Button variant="destructive" onClick={handleClearBackupToken} disabled={backupLoading}>
                <Unlink size={16} /> Supprimer
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Support Bot (secretary mode) */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Headphones size={16} className="text-primary" />
            Token Bot Support
          </CardTitle>
          <CardDescription>
            3ème bot indépendant, dédié au <b>mode secrétariat</b> : il est relié aux profils Telegram
            professionnels et journalise tous les échanges (lecture, réponse, marquage lu, suppression
            depuis le panel). Créez-le via @BotFather puis activez-le.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="support-bot-token">Token support</Label>
            <Input
              id="support-bot-token"
              type="password"
              placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
              value={supportBotToken}
              onChange={(e) => setSupportBotToken(e.target.value)}
              className="font-mono text-xs"
            />
            {supportBotUsername && (
              <p className="text-xs text-muted-foreground">
                Bot support : <span className="text-primary">@{supportBotUsername}</span>
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              onClick={handleSaveSupportToken}
              disabled={supportLoading || !supportBotToken.trim() || supportBotToken.includes("•")}
              className="flex-1"
              variant="secondary"
            >
              {supportLoading ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
              {hasSupport ? "Mettre à jour" : "Enregistrer"}
            </Button>
            {hasSupport && (
              <Button variant="destructive" onClick={handleClearSupportToken} disabled={supportLoading}>
                <Unlink size={16} /> Supprimer
              </Button>
            )}
          </div>
          {hasSupport && (
            <>
              <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
                <div>
                  <p className="text-sm font-medium">Mode secrétariat actif</p>
                  <p className="text-xs text-muted-foreground">
                    Active le webhook et l'enregistrement des messages reçus.
                  </p>
                </div>
                <Switch checked={supportEnabled} onCheckedChange={handleToggleSupport} disabled={supportLoading} />
              </div>
              <Button variant="outline" onClick={handleTestSupportBot} disabled={supportLoading} className="w-full justify-start">
                <Send size={16} /> Tester le bot support
              </Button>
            </>
          )}
        </CardContent>
      </Card>


      {/* Admin Telegram ID */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <UserCircle2 size={16} />
            Telegram ID admin
          </CardTitle>
          <CardDescription>
            Lie le compte admin {adminUsername ? <b>{adminUsername}</b> : "principal"} à votre compte Telegram personnel pour recevoir les notifications du bot.{" "}
            Récupérez votre ID via <a href="https://t.me/userinfobot" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">@userinfobot</a>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="admin-tg-id">Votre Telegram ID</Label>
            <Input
              id="admin-tg-id"
              type="text"
              inputMode="numeric"
              placeholder="123456789"
              value={adminTelegramId}
              onChange={(e) => setAdminTelegramId(e.target.value.replace(/[^\d]/g, ""))}
              className="font-mono text-sm"
             
              maxLength={15}
            />
          </div>
                      <Button onClick={handleSaveAdminTelegramId} disabled={savingAdminId} className="w-full">
              {savingAdminId ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
              {adminTelegramId.trim() ? "Lier mon compte" : "Supprimer la liaison"}
            </Button>
        </CardContent>
      </Card>

      {/* Actions */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Actions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button variant="outline" onClick={handleTestBot} disabled={testLoading} className="w-full justify-start">
            {testLoading ? <RefreshCw size={16} className="animate-spin" /> : <Send size={16} />}
            Tester la connexion
          </Button>
          {isConnected && botInfo && (
            <a href={`https://t.me/${botInfo.username}`} target="_blank" rel="noopener noreferrer" className="block">
              <Button variant="outline" className="w-full justify-start">
                <Bot size={16} />
                Ouvrir @{botInfo.username} sur Telegram
              </Button>
            </a>
          )}
        </CardContent>
      </Card>

      {/* Guide */}
      <Card className="bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <BookOpen size={16} />
            Guide de configuration
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Ouvrez Telegram et cherchez <span className="text-primary">@BotFather</span></li>
            <li>Envoyez la commande <code className="text-primary">/newbot</code></li>
            <li>Suivez les instructions pour créer votre bot</li>
            <li>Copiez le token fourni et collez-le dans la section Configuration</li>
            <li>Cliquez sur "Connecter" pour lier le bot</li>
            <li>Récupérez votre Telegram ID via <span className="text-primary">@userinfobot</span> et collez-le dans "Telegram ID admin" pour recevoir les notifications</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminTelegramConfig;
