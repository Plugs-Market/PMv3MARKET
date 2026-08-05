import { useEffect, useState } from "react";
import { ArrowLeft, Bot, Copy, RefreshCw, Loader2, CheckCircle2, AlertCircle, Globe, Server, Plus, Trash2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getAdminFunctionErrorMessage } from "@/lib/adminFunctionErrors";

type McpTool = { name: string; title?: string; description?: string };

type OAuthAdmin = { id: string; email: string; note: string | null; created_at: string };

type McpConfig = {
  online: boolean;
  status_message?: string;
  api_base: string;
  branded_endpoint: string;
  branded_online?: boolean;
  branded_status?: string;
  connection_endpoint?: string;
  direct_endpoint: string;
  oauth_issuer?: string;
  consent_url?: string;
  tools: McpTool[];
  tool_settings?: Record<string, boolean>;
  oauth_admins?: OAuthAdmin[];
};

const AdminMcpServer = ({ onBack }: { onBack: () => void }) => {
  const [cfg, setCfg] = useState<McpConfig | null>(null);
  const [oauthAdmins, setOauthAdmins] = useState<OAuthAdmin[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [toolSettings, setToolSettings] = useState<Record<string, boolean>>({});
  const [pendingTool, setPendingTool] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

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
      setOauthAdmins(data.oauth_admins || []);
      setToolSettings(data.tool_settings || {});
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



  const isEnabled = (name: string) => toolSettings[name] !== false;

  const toggleTool = async (name: string, enabled: boolean) => {
    setPendingTool(name);
    setToolSettings((prev) => ({ ...prev, [name]: enabled }));
    try {
      const data = await callConfig({ action: "set_tool_enabled", tool_name: name, enabled });
      setToolSettings(data.tool_settings || {});
      toast.success(enabled ? "Fonction activée" : "Fonction désactivée");
    } catch (e: any) {
      setToolSettings((prev) => ({ ...prev, [name]: !enabled }));
      toast.error(e?.message || "Modification impossible");
    } finally {
      setPendingTool(null);
    }
  };

  const toggleGroup = async (names: string[], enabled: boolean) => {
    if (!names.length) return;
    setPendingTool("__group__");
    try {
      const data = await callConfig({ action: "set_tools_enabled", tool_names: names, enabled });
      setToolSettings(data.tool_settings || {});
      toast.success(enabled ? "Groupe activé" : "Groupe désactivé");
    } catch (e: any) {
      toast.error(e?.message || "Modification impossible");
    } finally {
      setPendingTool(null);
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
            </div>
            {!cfg.online && cfg.status_message && (
              <p className="text-xs text-destructive">{cfg.status_message}</p>
            )}
            <p className="text-xs text-muted-foreground leading-relaxed">
              Le serveur est protégé par OAuth 2.1 : le client (ChatGPT, Claude…) ouvre une page de
              connexion puis une page de consentement, aucune clé n'est collée dans la conversation.
              Les outils <code className="text-[10px]">admin_*</code> exigent en plus que le compte connecté
              soit listé ci-dessous comme administrateur MCP. Aucune clé d'API n'est acceptée : chaque action
              admin est journalisée et limitée en débit.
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
            label="Lien de connexion à utiliser"
            value={cfg.connection_endpoint || cfg.direct_endpoint}
            icon={Server}
            hint={cfg.branded_online
              ? "Le proxy du domaine principal est actif : ce lien peut être ajouté à Claude, ChatGPT ou Cursor."
              : "Lien backend sécurisé compatible OAuth 2.1. Utilisez celui-ci tant que le proxy du domaine principal n'est pas actif."}
          />

          <EndpointRow
            label="Lien du domaine principal"
            value={cfg.branded_endpoint}
            icon={Globe}
            hint={cfg.branded_online
              ? "Proxy MCP opérationnel sur le domaine principal."
              : cfg.branded_status || "Ce lien n'est pas encore utilisable comme endpoint MCP."}
          />

          {!cfg.branded_online && (
            <Card className="p-4 border-destructive/50 bg-destructive/5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-destructive">
                <AlertCircle size={16} /> Domaine principal non routé vers MCP
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Le chemin <code>/mcp</code> renvoie la page du site au lieu du protocole MCP. Le lien de connexion
                affiché au-dessus reste pleinement sécurisé et utilise le même écran OAuth sur votre domaine principal.
              </p>
            </Card>
          )}

          {(() => {
            const all = cfg.tools || [];
            const groups = [
              {
                key: "public",
                label: "Fonctions publiques",
                hint: "Lecture du contenu public de la boutique (catalogue, avis, FAQ, blog) et mode d'emploi de l'API. Aucun droit particulier.",
                tools: all.filter((t) => t.name === "api_guide" || t.name.startsWith("list_") || t.name.startsWith("get_") || t.name.startsWith("search_")),
              },
              {
                key: "user",
                label: "OAuth utilisateur",
                hint: "Outils accessibles à tout compte connecté au connecteur via OAuth 2.1, sans autorisation admin.",
                tools: all.filter((t) => t.name.startsWith("me_") || t.name.startsWith("user_")),
              },
              {
                key: "admin",
                label: "OAuth admin",
                hint: "Réservés aux comptes listés dans « Comptes OAuth admin ». Chaque appel est journalisé et limité à 120 actions/minute.",
                tools: all.filter((t) => t.name.startsWith("admin_")),
              },
            ];
            return (
              <Card className="p-4 space-y-4">
                <div className="space-y-1">
                  <h3 className="font-semibold text-sm">
                    Outils exposés ({all.length}) — {all.filter((t) => isEnabled(t.name)).length} actif(s)
                  </h3>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Chaque fonction peut être coupée à tout moment : une fois désactivée, elle est refusée
                    pour tous les clients MCP connectés (y compris les comptes admin), sans avoir à
                    déconnecter le connecteur. Prise en compte en moins de 15 secondes.
                  </p>
                </div>
                {all.length === 0 && <p className="text-xs text-muted-foreground">Aucun outil détecté.</p>}
                {groups.map((g) => (
                  <div key={g.key} className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={g.key === "admin" ? "destructive" : g.key === "user" ? "secondary" : "outline"}>
                        {g.label}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground">{g.tools.length} outil(s)</span>
                      {g.tools.length > 0 && (
                        <div className="ml-auto flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            disabled={pendingTool !== null}
                            onClick={() => toggleGroup(g.tools.map((t) => t.name), true)}
                          >
                            Tout activer
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            disabled={pendingTool !== null}
                            onClick={() => toggleGroup(g.tools.map((t) => t.name), false)}
                          >
                            Tout couper
                          </Button>
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">{g.hint}</p>
                    {g.tools.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground italic">Aucun outil dans cette catégorie.</p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-border/50">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-muted/40">
                            <tr>
                              <th className="px-2.5 py-2 font-semibold">Outil</th>
                              <th className="px-2.5 py-2 font-semibold">Description</th>
                              <th className="px-2.5 py-2 font-semibold text-right">Actif</th>
                            </tr>
                          </thead>
                          <tbody>
                            {g.tools.map((t) => (
                              <tr key={t.name} className="border-t border-border/40 align-top">
                                <td className="px-2.5 py-2 min-w-[9rem]">
                                  <div className="font-medium">{t.title || t.name}</div>
                                  <code className="text-[10px] text-muted-foreground break-all">{t.name}</code>
                                </td>
                                <td className="px-2.5 py-2 text-[11px] text-muted-foreground leading-relaxed">
                                  {t.description}
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  <Switch
                                    checked={isEnabled(t.name)}
                                    disabled={pendingTool === t.name || pendingTool === "__group__"}
                                    onCheckedChange={(v) => toggleTool(t.name, v)}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </Card>
            );
          })()}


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

    </div>

  );
};

export default AdminMcpServer;
