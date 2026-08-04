import { useEffect, useState } from "react";
import { ArrowLeft, Bot, Copy, RefreshCw, Loader2, CheckCircle2, AlertCircle, Globe, Server, KeyRound, Plus, Trash2, Power, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getAdminFunctionErrorMessage } from "@/lib/adminFunctionErrors";

type McpTool = { name: string; title?: string; description?: string };

type McpKey = {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
};

type OAuthAdmin = { id: string; email: string; note: string | null; created_at: string };

type McpConfig = {
  online: boolean;
  status_message?: string;
  api_base: string;
  branded_endpoint: string;
  direct_endpoint: string;
  oauth_issuer?: string;
  consent_url?: string;
  tools: McpTool[];
  keys?: McpKey[];
  oauth_admins?: OAuthAdmin[];
};

const AdminMcpServer = ({ onBack }: { onBack: () => void }) => {
  const [cfg, setCfg] = useState<McpConfig | null>(null);
  const [keys, setKeys] = useState<McpKey[]>([]);
  const [oauthAdmins, setOauthAdmins] = useState<OAuthAdmin[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [canWrite, setCanWrite] = useState(true);
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  const callConfig = async (body: Record<string, unknown>) => {
    const session_token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("mcp-config", { body: { ...body, session_token } });
    const message = await getAdminFunctionErrorMessage(data, error, "Action impossible");
    if (message) throw new Error(message);
    return data as any;
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await callConfig({});
      setCfg(data as McpConfig);
      setKeys(data.keys || []);
      setOauthAdmins(data.oauth_admins || []);
    } catch (e: any) {
      toast.error(e?.message || "Chargement impossible");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copié dans le presse-papier");
    } catch {
      toast.error("Copie impossible");
    }
  };

  const createKey = async () => {
    setBusy(true);
    try {
      const data = await callConfig({ action: "create_key", name: newName, can_write: canWrite });
      setKeys(data.keys || []);
      setCreatedKey(data.api_key);
      setCreateOpen(false);
      setNewName("");
      toast.success("Clé créée");
    } catch (e: any) {
      toast.error(e?.message || "Création impossible");
    } finally {
      setBusy(false);
    }
  };

  const toggleKey = async (k: McpKey) => {
    try {
      const data = await callConfig({ action: "toggle_key", id: k.id, is_active: !k.is_active });
      setKeys(data.keys || []);
    } catch (e: any) {
      toast.error(e?.message || "Action impossible");
    }
  };

  const deleteKey = async (k: McpKey) => {
    if (!confirm(`Supprimer définitivement la clé « ${k.name} » ?`)) return;
    try {
      const data = await callConfig({ action: "delete_key", id: k.id });
      setKeys(data.keys || []);
      toast.success("Clé supprimée");
    } catch (e: any) {
      toast.error(e?.message || "Suppression impossible");
    }
  };

  const addOauthAdmin = async () => {
    setBusy(true);
    try {
      const data = await callConfig({ action: "add_oauth_admin", email: newAdminEmail });
      setOauthAdmins(data.oauth_admins || []);
      setNewAdminEmail("");
      toast.success("Compte OAuth autorisé");
    } catch (e: any) {
      toast.error(e?.message || "Ajout impossible");
    } finally {
      setBusy(false);
    }
  };

  const removeOauthAdmin = async (a: OAuthAdmin) => {
    if (!confirm(`Retirer l'accès admin MCP de ${a.email} ?`)) return;
    try {
      const data = await callConfig({ action: "remove_oauth_admin", id: a.id });
      setOauthAdmins(data.oauth_admins || []);
      toast.success("Accès retiré");
    } catch (e: any) {
      toast.error(e?.message || "Suppression impossible");
    }
  };



  const EndpointRow = ({ label, value, icon: Icon, hint }: { label: string; value: string; icon: typeof Globe; hint?: string }) => (
    <div className="rounded-xl border border-border/60 bg-card/50 p-3 space-y-2">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Icon size={16} className="text-primary shrink-0" />
        <span>{label}</span>
      </div>
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate rounded-lg bg-muted/60 px-2 py-1.5 text-xs">{value}</code>
        <Button size="icon" variant="outline" className="shrink-0 h-8 w-8" onClick={() => copy(value)}>
          <Copy size={14} />
        </Button>
      </div>
      {hint && <p className="text-[11px] text-muted-foreground leading-relaxed">{hint}</p>}
    </div>
  );

  return (
    <div className="px-4 py-6 pb-32 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Bot className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Serveur MCP</h2>
        <Button variant="ghost" size="icon" className="ml-auto" onClick={load} disabled={loading}>
          {loading ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
        </Button>
      </div>

      {loading && !cfg ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" /></div>
      ) : !cfg ? (
        <Card className="p-4 text-sm text-muted-foreground">Configuration indisponible.</Card>
      ) : (
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              {cfg.online ? (
                <Badge className="gap-1"><CheckCircle2 size={12} /> En ligne</Badge>
              ) : (
                <Badge variant="destructive" className="gap-1"><AlertCircle size={12} /> Hors ligne</Badge>
              )}
              <Badge variant="outline">OAuth 2.1</Badge>
              <Badge variant="outline">Clés admin</Badge>
            </div>
            {!cfg.online && cfg.status_message && (
              <p className="text-xs text-destructive">{cfg.status_message}</p>
            )}
            <p className="text-xs text-muted-foreground leading-relaxed">
              Le serveur est protégé par OAuth 2.1 : le client (ChatGPT, Claude…) ouvre une page de
              connexion puis une page de consentement, aucune clé n'est collée dans la conversation.
              Les outils <code className="text-[10px]">admin_*</code> exigent en plus que le compte connecté
              soit listé ci-dessous comme administrateur MCP (ou une clé <code className="text-[10px]">admin_key</code>).
            </p>
          </Card>

          <Card className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-primary shrink-0" />
              <h3 className="font-semibold text-sm">Comptes OAuth admin ({oauthAdmins.length})</h3>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Ces adresses e-mail peuvent utiliser les outils <code>admin_*</code> après connexion OAuth.
              Le compte doit d'abord être créé sur la page <code>/oauth/login</code> du site.
            </p>
            <div className="flex items-center gap-2">
              <Input
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="admin@exemple.com"
                className="h-9 text-sm"
              />
              <Button size="sm" className="shrink-0 gap-1" onClick={addOauthAdmin} disabled={busy || !newAdminEmail.trim()}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Ajouter
              </Button>
            </div>
            {oauthAdmins.length === 0 ? (
              <p className="text-xs text-muted-foreground">Aucun compte OAuth autorisé.</p>
            ) : (
              <div className="space-y-2">
                {oauthAdmins.map((a) => (
                  <div key={a.id} className="flex items-center gap-2 rounded-lg border border-border/50 p-2.5">
                    <span className="text-sm truncate flex-1 min-w-0">{a.email}</span>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive shrink-0" onClick={() => removeOauthAdmin(a)}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>


          <EndpointRow
            label="Lien de connexion (domaine principal)"
            value={cfg.branded_endpoint}
            icon={Globe}
            hint="À communiquer aux clients MCP. Nécessite le proxy Cloudflare (cloudflare/reseller-api-proxy.js) déployé sur votre domaine."
          />

          <EndpointRow
            label="Endpoint direct (backend)"
            value={cfg.direct_endpoint}
            icon={Server}
            hint="URL technique, toujours valable même sans proxy."
          />

          <Card className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound size={16} className="text-primary shrink-0" />
              <h3 className="font-semibold text-sm">Clés d'API admin ({keys.length})</h3>
              <Button size="sm" className="ml-auto gap-1" onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> Créer
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Une clé admin complet donne à l'assistant les mêmes pouvoirs que votre panel administrateur
              (outil <code>admin_call</code> sur tous les modules) en passant le paramètre
              <code className="mx-1">admin_key</code>. La clé n'est affichée qu'une seule fois à la création.
            </p>
            {keys.length === 0 ? (
              <p className="text-xs text-muted-foreground">Aucune clé créée.</p>
            ) : (
              <div className="space-y-2">
                {keys.map((k) => (
                  <div key={k.id} className="rounded-lg border border-border/50 p-2.5 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium truncate">{k.name}</span>
                      <Badge variant={k.is_active ? "default" : "secondary"} className="text-[10px]">
                        {k.is_active ? "Active" : "Désactivée"}
                      </Badge>
                      {k.scopes?.includes("admin:full") ? (
                        <Badge variant="outline" className="text-[10px]">Admin complet</Badge>
                      ) : k.scopes?.includes("products:write") ? (
                        <Badge variant="outline" className="text-[10px]">Écriture</Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px]">Lecture seule</Badge>
                      )}
                      <div className="ml-auto flex items-center gap-1">
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => toggleKey(k)}>
                          <Power size={14} />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => deleteKey(k)}>
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </div>
                    <code className="block text-[11px] text-muted-foreground">{k.key_prefix}••••••••</code>
                    <p className="text-[10px] text-muted-foreground">
                      {k.last_used_at ? `Dernière utilisation : ${new Date(k.last_used_at).toLocaleString("fr-FR")}` : "Jamais utilisée"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-4 space-y-3">

            <h3 className="font-semibold text-sm">Outils exposés ({cfg.tools?.length || 0})</h3>
            {(cfg.tools || []).length === 0 ? (
              <p className="text-xs text-muted-foreground">Aucun outil détecté.</p>
            ) : (
              <div className="space-y-2">
                {cfg.tools.map((t) => (
                  <div key={t.name} className="rounded-lg border border-border/50 p-2.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{t.title || t.name}</span>
                      <code className="text-[10px] text-muted-foreground">{t.name}</code>
                    </div>
                    {t.description && (
                      <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">{t.description}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-4 space-y-2">
            <h3 className="font-semibold text-sm">Comment connecter un assistant</h3>
            <ol className="text-xs text-muted-foreground space-y-1.5 list-decimal pl-4 leading-relaxed">
              <li>Ouvrez les réglages de connecteurs de l'assistant (ChatGPT, Claude, Cursor…).</li>
              <li>Ajoutez un connecteur MCP distant de type « Streamable HTTP ».</li>
              <li>Collez le lien de connexion ci-dessus. Laissez vides les champs « ID client / Secret OAuth » : le client s'enregistre automatiquement.</li>
              <li>L'assistant ouvre la page de connexion puis la page de consentement : approuvez pour établir la liaison.</li>
              <li>Pour les outils <code>admin_*</code>, connectez-vous avec un compte listé dans « Comptes OAuth admin » ci-dessus.</li>
            </ol>
          </Card>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="rounded-xl w-[calc(100vw-2rem)] max-w-sm">
          <DialogHeader><DialogTitle>Nouvelle clé MCP admin</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Nom de la clé</Label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex : ChatGPT Admin" />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
              <div>
                <p className="text-sm font-medium">Accès admin complet</p>
                <p className="text-[11px] text-muted-foreground">Mêmes pouvoirs que le panel admin : lecture, création et modification sur toutes les pages.</p>
              </div>
              <Switch checked={canWrite} onCheckedChange={setCanWrite} />
            </div>
            <Button className="w-full" onClick={createKey} disabled={busy}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : "Créer la clé"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!createdKey} onOpenChange={(o) => !o && setCreatedKey(null)}>
        <DialogContent className="rounded-xl w-[calc(100vw-2rem)] max-w-sm">
          <DialogHeader><DialogTitle>Clé créée</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Copiez cette clé maintenant : elle ne sera plus jamais affichée.
            </p>
            <code className="block break-all rounded-lg bg-muted/60 p-2.5 text-xs">{createdKey}</code>
            <Button className="w-full gap-2" onClick={() => createdKey && copy(createdKey)}>
              <Copy size={14} /> Copier la clé
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>

  );
};

export default AdminMcpServer;
