import { useEffect, useState } from "react";
import { ArrowLeft, Settings, Link as LinkIcon, Unlink, RefreshCw, CheckCircle, XCircle, Send, BookOpen, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getAdminFunctionErrorMessage } from "@/lib/adminFunctionErrors";

interface AdminDiscordConfigProps { onBack: () => void; }

const AdminDiscordConfig = ({ onBack }: AdminDiscordConfigProps) => {
  const [botToken, setBotToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [testLoading, setTestLoading] = useState(false);
  const [botInfo, setBotInfo] = useState<{ username: string; name: string; avatar: string | null; application_id: string | null } | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [oauthClientId, setOauthClientId] = useState("");
  const [oauthClientSecret, setOauthClientSecret] = useState("");
  const [oauthRedirectUri, setOauthRedirectUri] = useState("");
  const [oauthLoading, setOauthLoading] = useState(false);
  const [publicKey, setPublicKey] = useState("");
  const [publicKeySaving, setPublicKeySaving] = useState(false);
  const sessionToken = localStorage.getItem("plugs_market_token");

  const supaUrl = (import.meta.env.VITE_SUPABASE_URL as string) || "";
  const interactionsUrl = supaUrl ? `${supaUrl}/functions/v1/discord-interactions` : "";

  useEffect(() => { loadConfig(); loadOAuth(); /* eslint-disable-next-line */ }, []);


  const loadOAuth = async () => {
    const { data } = await supabase.functions.invoke("discord-verify", {
      body: { action: "get_oauth", session_token: sessionToken },
    });
    if (data) {
      setOauthClientId(data.client_id || "");
      setOauthClientSecret(data.client_secret_masked || "");
      setOauthRedirectUri(data.redirect_uri || "");
    }
  };

  const handleSaveOAuth = async () => {
    if (!oauthClientId.trim()) { toast.error("Client ID requis"); return; }
    setOauthLoading(true);
    try {
      const body: any = { action: "save_oauth", session_token: sessionToken, client_id: oauthClientId.trim() };
      if (oauthClientSecret && !oauthClientSecret.includes("•")) body.client_secret = oauthClientSecret.trim();
      const { data, error } = await supabase.functions.invoke("discord-verify", { body });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur sauvegarde OAuth2");
      if (message) { toast.error(message); return; }
      toast.success("OAuth2 enregistré");
      loadOAuth();
    } finally { setOauthLoading(false); }
  };

  const loadConfig = async () => {
    const { data } = await supabase.functions.invoke("admin-discord", {
      body: { action: "get_config", session_token: sessionToken },
    });
    if (data?.config) {
      const c = data.config;
      if (c.bot_username) {
        setBotInfo({
          username: c.bot_username,
          name: c.bot_name || c.bot_username,
          avatar: c.bot_avatar || null,
          application_id: c.application_id || null,
        });
      }
      setIsConnected(!!c.is_connected);
      if (c.bot_token_masked) setBotToken(c.bot_token_masked);
      setPublicKey(c.public_key || "");
    }
  };

  const handleSaveToken = async () => {
    if (!botToken.trim() || botToken.includes("•")) {
      toast.error("Entrez un token valide");
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "save_token", session_token: sessionToken, bot_token: botToken.trim() },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur sauvegarde token");
      if (message) { toast.error(message); return; }
      toast.success(`Bot ${data.bot_info?.username} connecté !`);
      setBotToken("•".repeat(20) + botToken.slice(-4));
      await loadConfig();
    } catch { toast.error("Erreur de connexion"); }
    finally { setLoading(false); }
  };

  const handleDisconnect = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "disconnect", session_token: sessionToken },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur déconnexion");
      if (message) { toast.error(message); return; }
      setBotInfo(null); setIsConnected(false); setBotToken("");
      toast.success("Bot déconnecté");
    } finally { setLoading(false); }
  };

  const handleSavePublicKey = async () => {
    const pk = publicKey.trim();
    if (!/^[0-9a-fA-F]{64}$/.test(pk)) { toast.error("Clé publique invalide (64 caractères hexadécimaux)"); return; }
    setPublicKeySaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "save_public_key", session_token: sessionToken, public_key: pk },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Erreur sauvegarde clé publique");
      if (message) { toast.error(message); return; }
      toast.success("Clé publique enregistrée");
      await loadConfig();
    } finally { setPublicKeySaving(false); }
  };

  const handleTestBot = async () => {
    setTestLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-discord", {
        body: { action: "test_bot", session_token: sessionToken },
      });
      const message = await getAdminFunctionErrorMessage(data, error, "Le bot ne répond pas");
      if (message) { toast.error(message); return; }
      toast.success("Le bot répond correctement !");
    } finally { setTestLoading(false); }
  };

  const inviteUrl = botInfo?.application_id
    ? `https://discord.com/oauth2/authorize?client_id=${botInfo.application_id}&scope=bot&permissions=8`
    : null;

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Settings className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Configuration Discord</h2>
      </div>

      {/* Statut */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            {isConnected ? <CheckCircle size={18} className="text-green-400" /> : <XCircle size={18} className="text-muted-foreground" />}
            Statut de connexion
          </CardTitle>
          <CardDescription>
            {isConnected && botInfo ? (
              <span className="flex items-center gap-2">
                {botInfo.avatar && <img src={botInfo.avatar} alt="" className="w-5 h-5 rounded-full" />}
                Connecté à <b>{botInfo.name}</b>
              </span>
            ) : "Aucun bot connecté"}
          </CardDescription>
        </CardHeader>
      </Card>

      {/* Token */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Token du Bot</CardTitle>
          <CardDescription>
            Obtenez votre token depuis le{" "}
            <a href="https://discord.com/developers/applications" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
              Discord Developer Portal
            </a>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="discord-token">Token</Label>
            <Input
              id="discord-token"
              type="password"
              placeholder="MTE...XXX.YYY.ZZZ"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              className="font-mono text-xs"
            />
          </div>
          <div className="flex gap-2">
            <Button onClick={handleSaveToken} disabled={loading || !botToken.trim()} className="flex-1">
              {loading ? <RefreshCw size={16} className="animate-spin" /> : <LinkIcon size={16} />}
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

      {/* Actions */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Actions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button variant="outline" onClick={handleTestBot} disabled={testLoading || !isConnected} className="w-full justify-start">
            {testLoading ? <RefreshCw size={16} className="animate-spin" /> : <Send size={16} />}
            Tester la connexion
          </Button>
          {inviteUrl && (
            <a href={inviteUrl} target="_blank" rel="noopener noreferrer" className="block">
              <Button variant="outline" className="w-full justify-start">
                <ExternalLink size={16} />
                Lien d'invitation du bot
              </Button>
            </a>
          )}
        </CardContent>
      </Card>

      {/* Interactions Endpoint (boutons interactifs) */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Interactions Endpoint (boutons interactifs)</CardTitle>
          <CardDescription>
            Permet aux boutons colorés (Primaire / Secondaire / Succès / Danger) de réagir aux clics : message éphémère avec lien, message public, ou ajout/retrait de rôle.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {interactionsUrl && (
            <div className="text-xs">
              <Label className="text-xs">URL à coller dans le Discord Developer Portal</Label>
              <button
                onClick={() => { navigator.clipboard.writeText(interactionsUrl); toast.success("Copié"); }}
                className="block w-full font-mono break-all text-left text-primary hover:underline mt-1"
              >{interactionsUrl}</button>
            </div>
          )}
          <div>
            <Label htmlFor="discord-public-key">Clé publique (Public Key)</Label>
            <Input
              id="discord-public-key"
              value={publicKey}
              onChange={(e) => setPublicKey(e.target.value)}
              placeholder="64 caractères hexadécimaux"
              className="font-mono text-xs"
              maxLength={64}
            />
          </div>
          <Button onClick={handleSavePublicKey} disabled={publicKeySaving || !publicKey.trim()} className="w-full">
            {publicKeySaving ? <RefreshCw size={16} className="animate-spin" /> : <LinkIcon size={16} />}
            Enregistrer la clé publique
          </Button>

          <details className="text-sm text-muted-foreground mt-2">
            <summary className="cursor-pointer text-primary hover:underline">📖 Guide étape par étape</summary>
            <ol className="mt-2 space-y-2 list-decimal list-inside pl-1">
              <li>Ouvrez le <a href="https://discord.com/developers/applications" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Discord Developer Portal</a> et sélectionnez votre application.</li>
              <li>Dans l'onglet <b>General Information</b>, repérez le champ <b>Public Key</b> et copiez sa valeur (64 caractères hexadécimaux).</li>
              <li>Collez cette clé dans le champ <b>Clé publique</b> ci-dessus et cliquez sur <b>Enregistrer</b>.</li>
              <li>Toujours dans <b>General Information</b>, trouvez le champ <b>Interactions Endpoint URL</b>.</li>
              <li>Collez-y l'URL affichée ci-dessus, puis cliquez sur <b>Save Changes</b>. Discord va envoyer un test : si la clé publique est correcte, l'enregistrement réussit.</li>
              <li>C'est tout — vos boutons colorés peuvent maintenant exécuter des actions au clic dans Discord.</li>
            </ol>
            <p className="mt-2 text-xs">
              ⚠️ Si Discord refuse l'URL : vérifiez que vous avez bien collé la <b>même</b> clé publique côté Discord ET côté ici. La clé publique est publique (pas un secret) et change si vous régénérez le bot.
            </p>
          </details>
        </CardContent>
      </Card>

      {/* OAuth2 */}
      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">OAuth2 (vérification utilisateurs)</CardTitle>
          <CardDescription>Permet de créer des liens de vérification qui ajoutent automatiquement les utilisateurs à un serveur.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {oauthRedirectUri && (
            <div className="text-xs">
              <Label className="text-xs">Redirect URI (à ajouter dans Discord Developer Portal → OAuth2)</Label>
              <button
                onClick={() => { navigator.clipboard.writeText(oauthRedirectUri); toast.success("Copié"); }}
                className="block w-full font-mono break-all text-left text-primary hover:underline mt-1"
              >{oauthRedirectUri}</button>
            </div>
          )}
          <div>
            <Label htmlFor="oauth-client-id">Client ID</Label>
            <Input id="oauth-client-id" value={oauthClientId} onChange={(e) => setOauthClientId(e.target.value)} placeholder="Application ID Discord" className="font-mono text-xs" />
          </div>
          <div>
            <Label htmlFor="oauth-client-secret">Client Secret</Label>
            <Input id="oauth-client-secret" type="password" value={oauthClientSecret} onChange={(e) => setOauthClientSecret(e.target.value)} placeholder="Client secret OAuth2" className="font-mono text-xs" />
          </div>
          <Button onClick={handleSaveOAuth} disabled={oauthLoading || !oauthClientId.trim()} className="w-full">
            {oauthLoading ? <RefreshCw size={16} className="animate-spin" /> : <LinkIcon size={16} />}
            Enregistrer OAuth2
          </Button>
        </CardContent>
      </Card>

      {/* Guide */}
      <Card className="bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <BookOpen size={16} /> Guide : créer & ajouter le bot
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>
              Allez sur le{" "}
              <a href="https://discord.com/developers/applications" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                Discord Developer Portal
              </a>{" "}
              et cliquez sur <b>New Application</b>.
            </li>
            <li>Donnez un nom à votre application puis ouvrez l'onglet <b>Bot</b> dans le menu latéral.</li>
            <li>Cliquez sur <b>Reset Token</b> puis <b>Copy</b> pour récupérer le token du bot.</li>
            <li>
              Activez les <b>Privileged Gateway Intents</b> dont vous avez besoin (Server Members, Message Content, Presence).
            </li>
            <li>Collez le token ci-dessus et cliquez sur <b>Connecter</b>.</li>
            <li>
              Pour ajouter le bot à un serveur : ouvrez le menu <b>OAuth2 → URL Generator</b>, cochez le scope <code className="text-primary">bot</code>{" "}
              (et éventuellement <code className="text-primary">applications.commands</code>), choisissez les permissions souhaitées puis ouvrez l'URL générée.
            </li>
            <li>Une fois le bot connecté, le bouton <b>Lien d'invitation du bot</b> apparaîtra ci-dessus (permissions Admin par défaut).</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminDiscordConfig;
