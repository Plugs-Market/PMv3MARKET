import { useEffect, useState } from "react";
import { mcpConfigInvoke } from "@/lib/mcp/mcp-config-client";
import { ArrowLeft, Bot, Copy, RefreshCw, Loader2, CheckCircle2, AlertCircle, Globe, Server, Plus, Trash2, ShieldCheck, ChevronDown, ChevronUp } from "lucide-react";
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
  direct_endpoint: string;
  oauth_issuer?: string;
  tools: McpTool[];
  tool_settings?: Record<string, boolean>;
  oauth_admins?: OAuthAdmin[];
};

const AdminMcpServer = ({ onBack }: { onBack: () => void }) => {
  const [cfg, setCfg] = useState<McpConfig | null>(null);
  const [oauthAdmins, setOauthAdmins] = useState<OAuthAdmin[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [toolSettings, setToolSettings] = useState<Record<string, boolean>>({});
  const [expandedDescriptions, setExpandedDescriptions] = useState<Record<string, boolean>>({});
  const [pendingTool, setPendingTool] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const callConfig = async (body: Record<string, unknown>) => {
    const session_token = localStorage.getItem("plugs_market_token");
    const { data, error } = await mcpConfigInvoke({ body: { ...body, session_token } });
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

  const toggleDescription = (name: string) => {
    setExpandedDescriptions((prev) => ({ ...prev, [name]: !prev[name] }));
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
              Le serveur est privé et protégé par OAuth 2.1 : le client (ChatGPT, Claude…) ouvre une page de
              connexion puis une page de consentement. Aucun outil public ni accès utilisateur n'est exposé.
              Le compte connecté doit être listé ci-dessous comme administrateur MCP. Aucune clé d'API n'est
              acceptée : chaque action admin est journalisée et limitée en débit.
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
            label="Endpoint direct privé"
            value={cfg.direct_endpoint}
            icon={Server}
            hint="Endpoint backend sécurisé par OAuth 2.1. Utilisez uniquement ce lien dans Claude, ChatGPT ou Cursor. Les outils sont réservés aux comptes OAuth admin autorisés ci-dessus."
          />

          {(() => {
            const all = cfg.tools || [];
            const groups = [
              {
                key: "read",
                label: "Lecture catalogue & contenu",
                hint: "Consultation du catalogue, des avis, du blog et de la FAQ. Accessibles uniquement aux comptes OAuth admin autorisés (le serveur est privé).",
                tools: all.filter((t) => !t.name.startsWith("admin_")),
              },
              {
                key: "admin",
                label: "Administration (lecture & écriture)",
                hint: "Outils d'administration réservés aux comptes listés dans « Comptes OAuth admin ». Chaque appel est journalisé et limité à 120 actions/minute.",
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
                            {g.tools.map((t) => {
                              const isDescriptionExpanded = expandedDescriptions[t.name] === true;
                              return (
                                <tr key={t.name} className="border-t border-border/40 align-top">
                                  <td className="px-2.5 py-2 min-w-[9rem]">
                                    <div className="font-medium">{t.title || t.name}</div>
                                    <code className="text-[10px] text-muted-foreground break-all">{t.name}</code>
                                  </td>
                                  <td className="px-2.5 py-2 text-[11px] text-muted-foreground leading-relaxed">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      className="h-auto w-full justify-start whitespace-normal p-0 text-left text-[11px] font-normal leading-relaxed text-muted-foreground hover:bg-transparent hover:text-foreground"
                                      aria-expanded={isDescriptionExpanded}
                                      aria-label={`${isDescriptionExpanded ? "Replier" : "Afficher"} la description de ${t.title || t.name}`}
                                      title={isDescriptionExpanded ? "Replier la description" : "Afficher la description complète"}
                                      onClick={() => toggleDescription(t.name)}
                                    >
                                      <span className={isDescriptionExpanded ? "" : "line-clamp-2"}>
                                        {t.description || "Aucune description disponible."}
                                      </span>
                                      <span className="ml-1 inline-flex shrink-0 align-middle text-primary" aria-hidden="true">
                                        {isDescriptionExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                      </span>
                                    </Button>
                                  </td>
                                  <td className="px-2.5 py-2 text-right">
                                    <Switch
                                      checked={isEnabled(t.name)}
                                      disabled={pendingTool === t.name || pendingTool === "__group__"}
                                      onCheckedChange={(v) => toggleTool(t.name, v)}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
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
            <h3 className="font-semibold text-sm">Connexion privée</h3>
            <ol className="text-xs text-muted-foreground space-y-1.5 list-decimal pl-4 leading-relaxed">
              <li>Ouvrez les réglages de connecteurs de l'assistant (ChatGPT, Claude, Cursor…).</li>
              <li>Ajoutez un connecteur MCP distant de type « Streamable HTTP ».</li>
              <li>Copiez uniquement l'endpoint direct privé affiché ci-dessus. Laissez vides les champs « ID client / Secret OAuth » : le client s'enregistre automatiquement.</li>
              <li>Connectez-vous avec un compte listé dans « Comptes OAuth admin », puis approuvez la page de consentement.</li>
              <li>Un compte OAuth non autorisé peut se connecter au protocole, mais ne peut exécuter aucun outil d'administration.</li>
            </ol>
          </Card>
        </div>
      )}

    </div>

  );
};

export default AdminMcpServer;
