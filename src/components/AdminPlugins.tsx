import { useState, useEffect } from "react";
import { ArrowLeft, Puzzle, Plus, Webhook, Key, Trash2, Power, PowerOff, ChevronRight, Send, Eye, EyeOff, Copy, AlertTriangle, CheckCircle, XCircle, Clock, Loader2, Code, Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Plugin {
  id: string;
  name: string;
  description: string;
  version: string;
  is_active: boolean;
  plugin_type: string;
  config: Record<string, unknown>;
  webhook_count: number;
  api_key_count: number;
  created_at: string;
}

interface PluginWebhook {
  id: string;
  plugin_id: string;
  event_name: string;
  url: string;
  secret: string | null;
  is_active: boolean;
  last_triggered_at: string | null;
  last_status: number | null;
  failure_count: number;
}

interface ApiKeyItem {
  id: string;
  plugin_id: string;
  key_prefix: string;
  label: string;
  permissions: string[];
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

interface WebhookLog {
  id: string;
  webhook_id: string;
  event_name: string;
  payload: Record<string, unknown>;
  response_status: number | null;
  response_body: string | null;
  created_at: string;
}

const EVENTS = [
  { name: "order.created", label: "Commande créée" },
  { name: "user.registered", label: "Inscription utilisateur" },
  { name: "cart.checkout", label: "Checkout panier" },
  { name: "user.login", label: "Connexion utilisateur" },
];

const PERMISSIONS = [
  { value: "read:products", label: "Lire les produits" },
  { value: "read:orders", label: "Lire les commandes" },
  { value: "read:users", label: "Lire les utilisateurs" },
];

const getToken = () => localStorage.getItem("plugs_market_token");

const AdminPlugins = ({ onBack, isReadOnly = false }: { onBack: () => void; isReadOnly?: boolean }) => {
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPlugin, setSelectedPlugin] = useState<Plugin | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDesc, setCreateDesc] = useState("");
  const [createType, setCreateType] = useState("webhook");
  const [saving, setSaving] = useState(false);

  // Detail view state
  const [detailTab, setDetailTab] = useState<"webhooks" | "apikeys" | "logs">("webhooks");
  const [webhooks, setWebhooks] = useState<PluginWebhook[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [logs, setLogs] = useState<WebhookLog[]>([]);
  const [showAddWebhook, setShowAddWebhook] = useState(false);
  const [whEventName, setWhEventName] = useState("order.created");
  const [whUrl, setWhUrl] = useState("");
  const [whSecret, setWhSecret] = useState("");
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [apiKeyLabel, setApiKeyLabel] = useState("");
  const [apiKeyPerms, setApiKeyPerms] = useState<string[]>(["read:products", "read:orders"]);
  const [showGenerateKey, setShowGenerateKey] = useState(false);

  const downloadApiDoc = () => {
    const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/plugin-api`;
    const doc = `# PLUGS MARKET — Documentation API Plugin
> Fichier généré automatiquement. Fournissez ce document à Lovable ou un développeur pour créer un plugin.

---

## 🔑 Authentification

Toutes les requêtes développeur nécessitent une **clé API** envoyée dans le header :

\`\`\`
X-Api-Key: plg_votre_cle_api_ici
\`\`\`

L'admin génère les clés depuis le panel **Plugins & API > [Plugin] > Clés API**.

---

## 🌐 Endpoint de base

\`\`\`
POST ${baseUrl}
Content-Type: application/json
X-Api-Key: plg_xxx...
\`\`\`

Toutes les requêtes sont des **POST JSON** avec un champ \`action\`.

---

## 📦 Actions disponibles (API développeur)

### \`dev:list_products\`
**Permission requise :** \`read:products\`

Retourne la liste des produits du catalogue.

\`\`\`json
{ "action": "dev:list_products" }
\`\`\`

**Réponse :**
\`\`\`json
{
  "success": true,
  "products": [
    { "id": "uuid", "name": "Nom", "price": 10.00, "product_type": "MEET-UP", "image_url": "...", "created_at": "..." }
  ]
}
\`\`\`

---

### \`dev:list_orders\`
**Permission requise :** \`read:orders\`

Retourne les dernières commandes.

\`\`\`json
{ "action": "dev:list_orders", "limit": 50 }
\`\`\`

**Réponse :**
\`\`\`json
{
  "success": true,
  "orders": [
    { "id": "uuid", "user_id": "uuid", "total": 25.00, "status": "completed", "created_at": "..." }
  ]
}
\`\`\`

---

### \`dev:list_users\`
**Permission requise :** \`read:users\`

Retourne les utilisateurs enregistrés (limité à 50).

\`\`\`json
{ "action": "dev:list_users" }
\`\`\`

**Réponse :**
\`\`\`json
{
  "success": true,
  "users": [
    { "id": "uuid", "username": "pseudo", "grade": "membre", "created_at": "..." }
  ]
}
\`\`\`

---

### \`dev:list_events\`
**Aucune permission spécifique requise.**

Retourne les événements webhook disponibles.

\`\`\`json
{ "action": "dev:list_events" }
\`\`\`

**Réponse :**
\`\`\`json
{
  "success": true,
  "events": [
    { "name": "order.created", "description": "Déclenché après un achat réussi" },
    { "name": "user.registered", "description": "Déclenché après une inscription" },
    { "name": "cart.checkout", "description": "Déclenché au début du checkout" },
    { "name": "user.login", "description": "Déclenché après une connexion" }
  ]
}
\`\`\`

---

## 🔔 Webhooks

Les webhooks envoient des requêtes **POST** à votre URL lorsqu'un événement se produit.

### Format du payload webhook

\`\`\`json
{
  "event": "order.created",
  "data": { /* données spécifiques à l'événement */ },
  "timestamp": "2026-03-30T12:00:00.000Z"
}
\`\`\`

### Vérification de signature (optionnel)

Si un **secret** est configuré, le header \`X-Webhook-Signature\` contient un HMAC-SHA256 du body :

\`\`\`
X-Webhook-Signature: <hex_hmac_sha256(body, secret)>
\`\`\`

**Vérification côté serveur (Node.js) :**
\`\`\`javascript
const crypto = require('crypto');
function verifySignature(body, secret, signature) {
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
\`\`\`

---

## 📋 Événements webhook détaillés

### \`order.created\`
\`\`\`json
{ "order_id": "uuid", "user_id": "uuid", "total": 25.00, "items_count": 3 }
\`\`\`

### \`user.registered\`
\`\`\`json
{ "user_id": "uuid", "username": "pseudo" }
\`\`\`

### \`user.login\`
\`\`\`json
{ "user_id": "uuid", "username": "pseudo" }
\`\`\`

### \`cart.checkout\`
\`\`\`json
{ "user_id": "uuid", "total": 50.00, "items_count": 5 }
\`\`\`

---

## 🔐 Permissions disponibles

| Permission | Description |
|---|---|
| \`read:products\` | Accès en lecture au catalogue produits |
| \`read:orders\` | Accès en lecture aux commandes |
| \`read:users\` | Accès en lecture aux utilisateurs |

---

## ⚠️ Limites & erreurs

- **Rate limit** : Pas de limite stricte pour l'instant, utilisez raisonnablement.
- **Timeout webhook** : 10 secondes max pour répondre.
- **Erreurs** : Après plusieurs échecs consécutifs, les webhooks peuvent être désactivés automatiquement.

### Codes d'erreur courants

| Status | Signification |
|---|---|
| 401 | Clé API invalide ou manquante |
| 403 | Permission insuffisante |
| 400 | Action inconnue ou données manquantes |
| 500 | Erreur serveur |

---

## 🚀 Exemple complet (cURL)

\`\`\`bash
curl -X POST ${baseUrl} \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: plg_votre_cle_api" \\
  -d '{"action": "dev:list_products"}'
\`\`\`

## 🚀 Exemple complet (JavaScript/fetch)

\`\`\`javascript
const response = await fetch("${baseUrl}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Api-Key": "plg_votre_cle_api"
  },
  body: JSON.stringify({ action: "dev:list_products" })
});
const data = await response.json();
console.log(data.products);
\`\`\`

---

*Généré le ${new Date().toLocaleDateString("fr-FR")} — PLUGS MARKET Plugin System v1.0*
`;

    const blob = new Blob([doc], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "PLUGS_MARKET_API_Documentation.md";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Documentation téléchargée !");
  };

  const fetchPlugins = async () => {
    setLoading(true);
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "list_plugins", token: getToken() },
    });
    if (data?.success) setPlugins(data.plugins);
    setLoading(false);
  };

  useEffect(() => { fetchPlugins(); }, []);

  const fetchDetail = async (plugin: Plugin) => {
    const [whRes, akRes, logRes] = await Promise.all([
      supabase.functions.invoke("plugin-api", { body: { action: "list_webhooks", token: getToken(), plugin_id: plugin.id } }),
      supabase.functions.invoke("plugin-api", { body: { action: "list_api_keys", token: getToken(), plugin_id: plugin.id } }),
      supabase.functions.invoke("plugin-api", { body: { action: "webhook_logs", token: getToken(), plugin_id: plugin.id } }),
    ]);
    if (whRes.data?.success) setWebhooks(whRes.data.webhooks);
    if (akRes.data?.success) setApiKeys(akRes.data.api_keys);
    if (logRes.data?.success) setLogs(logRes.data.logs);
  };

  const openPlugin = (p: Plugin) => {
    setSelectedPlugin(p);
    setDetailTab("webhooks");
    fetchDetail(p);
  };

  const handleCreate = async () => {
    if (!createName.trim()) return;
    setSaving(true);
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "create_plugin", token: getToken(), name: createName, description: createDesc, plugin_type: createType },
    });
    if (data?.success) {
      toast.success("Plugin créé");
      setShowCreate(false);
      setCreateName("");
      setCreateDesc("");
      fetchPlugins();
    } else toast.error(data?.error || "Erreur");
    setSaving(false);
  };

  const togglePlugin = async (plugin: Plugin) => {
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "update_plugin", token: getToken(), plugin_id: plugin.id, is_active: !plugin.is_active },
    });
    if (data?.success) {
      toast.success(plugin.is_active ? "Plugin désactivé" : "Plugin activé");
      fetchPlugins();
      if (selectedPlugin?.id === plugin.id) setSelectedPlugin({ ...plugin, is_active: !plugin.is_active });
    }
  };

  const deletePlugin = async (id: string) => {
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "delete_plugin", token: getToken(), plugin_id: id },
    });
    if (data?.success) {
      toast.success("Plugin supprimé");
      if (selectedPlugin?.id === id) setSelectedPlugin(null);
      fetchPlugins();
    }
  };

  const addWebhook = async () => {
    if (!whUrl.trim() || !selectedPlugin) return;
    setSaving(true);
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "create_webhook", token: getToken(), plugin_id: selectedPlugin.id, event_name: whEventName, url: whUrl, secret: whSecret || undefined },
    });
    if (data?.success) {
      toast.success("Webhook ajouté");
      setShowAddWebhook(false);
      setWhUrl("");
      setWhSecret("");
      fetchDetail(selectedPlugin);
    } else toast.error(data?.error || "Erreur");
    setSaving(false);
  };

  const deleteWebhook = async (id: string) => {
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "delete_webhook", token: getToken(), webhook_id: id },
    });
    if (data?.success && selectedPlugin) { toast.success("Supprimé"); fetchDetail(selectedPlugin); }
  };

  const testWebhook = async (id: string) => {
    toast.info("Test en cours...");
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "test_webhook", token: getToken(), webhook_id: id },
    });
    if (data?.success) {
      toast.success(`Réponse: ${data.status}`);
      if (selectedPlugin) fetchDetail(selectedPlugin);
    } else toast.error(data?.error || "Échec du test");
  };

  const generateApiKey = async () => {
    if (!selectedPlugin) return;
    setSaving(true);
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "generate_api_key", token: getToken(), plugin_id: selectedPlugin.id, label: apiKeyLabel || "Default", permissions: apiKeyPerms },
    });
    if (data?.success) {
      setGeneratedKey(data.api_key);
      toast.success("Clé générée — copiez-la maintenant !");
      fetchDetail(selectedPlugin);
    } else toast.error(data?.error || "Erreur");
    setSaving(false);
  };

  const deleteApiKey = async (id: string) => {
    const { data } = await supabase.functions.invoke("plugin-api", {
      body: { action: "delete_api_key", token: getToken(), api_key_id: id },
    });
    if (data?.success && selectedPlugin) { toast.success("Clé supprimée"); fetchDetail(selectedPlugin); }
  };

  // --- DETAIL VIEW ---
  if (selectedPlugin) {
    return (
      <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={() => setSelectedPlugin(null)}><ArrowLeft size={20} /></Button>
          <Puzzle className="text-primary" size={20} />
          <div className="flex-1 min-w-0">
            <h2 className="font-display text-lg font-bold neon-text truncate">{selectedPlugin.name}</h2>
            <p className="text-xs text-muted-foreground">{selectedPlugin.description || "Aucune description"}</p>
          </div>
          <Badge variant={selectedPlugin.is_active ? "default" : "secondary"}>
            {selectedPlugin.is_active ? "Actif" : "Inactif"}
          </Badge>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mb-4 p-1 rounded-lg bg-secondary/50">
          {[
            { key: "webhooks" as const, label: "Webhooks", icon: Webhook },
            { key: "apikeys" as const, label: "Clés API", icon: Key },
            { key: "logs" as const, label: "Logs", icon: Clock },
          ].map(tab => (
            <button
              key={tab.key}
              onClick={() => setDetailTab(tab.key)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-all ${
                detailTab === tab.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <tab.icon size={14} />{tab.label}
            </button>
          ))}
        </div>

        {/* WEBHOOKS TAB */}
        {detailTab === "webhooks" && (
          <div className="space-y-3">
            {!isReadOnly && (
              <Button size="sm" variant="outline" className="w-full gap-2" onClick={() => setShowAddWebhook(true)}>
                <Plus size={14} /> Ajouter un webhook
              </Button>
            )}
            {webhooks.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-8">Aucun webhook configuré</p>
            ) : webhooks.map(wh => (
              <div key={wh.id} className="p-3 rounded-xl bg-card border border-border space-y-2">
                <div className="flex items-center justify-between">
                  <Badge variant="outline" className="text-xs">{wh.event_name}</Badge>
                  <div className="flex items-center gap-1">
                    {wh.last_status !== null && (
                      wh.last_status >= 200 && wh.last_status < 300
                        ? <CheckCircle size={14} className="text-green-500" />
                        : <XCircle size={14} className="text-destructive" />
                    )}
                    {wh.failure_count > 0 && (
                      <Badge variant="destructive" className="text-[10px]">{wh.failure_count} erreurs</Badge>
                    )}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground font-mono truncate">{wh.url}</p>
                <div className="flex items-center gap-2">
                  {!isReadOnly && (
                    <>
                      <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => testWebhook(wh.id)}>
                        <Send size={12} /> Test
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive gap-1" onClick={() => deleteWebhook(wh.id)}>
                        <Trash2 size={12} />
                      </Button>
                    </>
                  )}
                  {wh.last_triggered_at && (
                    <span className="text-[10px] text-muted-foreground ml-auto">
                      Dernier: {new Date(wh.last_triggered_at).toLocaleString("fr-FR")}
                    </span>
                  )}
                </div>
              </div>
            ))}

            {/* Add Webhook Dialog */}
            <Dialog open={showAddWebhook} onOpenChange={setShowAddWebhook}>
              <DialogContent className="max-w-sm">
                <DialogHeader><DialogTitle>Ajouter un webhook</DialogTitle></DialogHeader>
                <div className="space-y-3">
                  <div>
                    <Label className="text-xs">Événement</Label>
                    <Select value={whEventName} onValueChange={setWhEventName}>
                      <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {EVENTS.map(e => <SelectItem key={e.name} value={e.name}>{e.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">URL</Label>
                    <Input value={whUrl} onChange={e => setWhUrl(e.target.value)} placeholder="https://example.com/webhook" className="mt-1 font-mono text-xs" />
                  </div>
                  <div>
                    <Label className="text-xs">Secret (optionnel, pour signature HMAC)</Label>
                    <Input value={whSecret} onChange={e => setWhSecret(e.target.value)} placeholder="my_secret_key" className="mt-1 font-mono text-xs" />
                  </div>
                  <Button className="w-full" disabled={!whUrl.trim() || saving} onClick={addWebhook}>
                    {saving ? <Loader2 size={14} className="animate-spin" /> : "Ajouter"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        )}

        {/* API KEYS TAB */}
        {detailTab === "apikeys" && (
          <div className="space-y-3">
            {!isReadOnly && (
              <Button size="sm" variant="outline" className="w-full gap-2" onClick={() => { setShowGenerateKey(true); setGeneratedKey(null); setApiKeyLabel(""); }}>
                <Plus size={14} /> Générer une clé API
              </Button>
            )}
            {apiKeys.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-8">Aucune clé API</p>
            ) : apiKeys.map(ak => (
              <div key={ak.id} className="p-3 rounded-xl bg-card border border-border space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-foreground">{ak.label}</span>
                  <Badge variant={ak.is_active ? "default" : "secondary"} className="text-[10px]">
                    {ak.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <p className="text-xs font-mono text-muted-foreground">{ak.key_prefix}••••••••</p>
                <div className="flex flex-wrap gap-1">
                  {ak.permissions.map(p => (
                    <Badge key={p} variant="outline" className="text-[10px]">{p}</Badge>
                  ))}
                </div>
                <div className="flex items-center justify-between">
                  {ak.last_used_at ? (
                    <span className="text-[10px] text-muted-foreground">Utilisée: {new Date(ak.last_used_at).toLocaleString("fr-FR")}</span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">Jamais utilisée</span>
                  )}
                  {!isReadOnly && (
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive" onClick={() => deleteApiKey(ak.id)}>
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
              </div>
            ))}

            {/* Generate Key Dialog */}
            <Dialog open={showGenerateKey} onOpenChange={v => { setShowGenerateKey(v); if (!v) setGeneratedKey(null); }}>
              <DialogContent className="max-w-sm">
                <DialogHeader><DialogTitle>Générer une clé API</DialogTitle></DialogHeader>
                {generatedKey ? (
                  <div className="space-y-3">
                    <div className="p-3 rounded-lg bg-primary/10 border border-primary/30">
                      <p className="text-xs text-muted-foreground mb-1">⚠️ Copiez cette clé maintenant, elle ne sera plus affichée :</p>
                      <div className="flex items-center gap-2">
                        <code className="text-xs font-mono text-primary break-all flex-1">{generatedKey}</code>
                        <Button size="sm" variant="ghost" className="shrink-0" onClick={() => { navigator.clipboard.writeText(generatedKey); toast.success("Copié !"); }}>
                          <Copy size={14} />
                        </Button>
                      </div>
                    </div>
                    <Button className="w-full" onClick={() => { setShowGenerateKey(false); setGeneratedKey(null); }}>Fermer</Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <Label className="text-xs">Label</Label>
                      <Input value={apiKeyLabel} onChange={e => setApiKeyLabel(e.target.value)} placeholder="Mon intégration" className="mt-1" />
                    </div>
                    <div>
                      <Label className="text-xs">Permissions</Label>
                      <div className="space-y-2 mt-1">
                        {PERMISSIONS.map(p => (
                          <label key={p.value} className="flex items-center gap-2 text-xs text-foreground">
                            <input
                              type="checkbox"
                              checked={apiKeyPerms.includes(p.value)}
                              onChange={e => {
                                if (e.target.checked) setApiKeyPerms(prev => [...prev, p.value]);
                                else setApiKeyPerms(prev => prev.filter(x => x !== p.value));
                              }}
                              className="rounded"
                            />
                            {p.label}
                          </label>
                        ))}
                      </div>
                    </div>
                    <Button className="w-full" disabled={saving} onClick={generateApiKey}>
                      {saving ? <Loader2 size={14} className="animate-spin" /> : "Générer"}
                    </Button>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          </div>
        )}

        {/* LOGS TAB */}
        {detailTab === "logs" && (
          <div className="space-y-2">
            {logs.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-8">Aucun log</p>
            ) : logs.map(log => (
              <div key={log.id} className="p-3 rounded-xl bg-card border border-border space-y-1">
                <div className="flex items-center justify-between">
                  <Badge variant="outline" className="text-[10px]">{log.event_name}</Badge>
                  <div className="flex items-center gap-1">
                    {log.response_status !== null && (
                      <>
                        {log.response_status >= 200 && log.response_status < 300
                          ? <CheckCircle size={12} className="text-green-500" />
                          : <XCircle size={12} className="text-destructive" />}
                        <span className="text-[10px] font-mono text-muted-foreground">{log.response_status}</span>
                      </>
                    )}
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground">{new Date(log.created_at).toLocaleString("fr-FR")}</p>
                {log.response_body && (
                  <pre className="text-[10px] text-muted-foreground bg-secondary/50 rounded p-1.5 overflow-x-auto max-h-20">{log.response_body.slice(0, 200)}</pre>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // --- LIST VIEW ---
  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <Puzzle className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Plugins & API</h2>
      </div>

      {/* Info banner */}
      <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 mb-4 space-y-1">
        <div className="flex items-center gap-2">
          <Code size={14} className="text-primary" />
          <span className="text-xs font-semibold text-foreground">Système de Plugins</span>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Créez des plugins avec des webhooks pour recevoir des événements en temps réel, et des clés API pour accéder aux données du site depuis des applications externes.
        </p>
      </div>

      <div className="flex gap-2 mb-4">
        {!isReadOnly && (
          <Button className="flex-1 gap-2" variant="outline" onClick={() => setShowCreate(true)}>
            <Plus size={16} /> Créer un plugin
          </Button>
        )}
        <Button variant="outline" className="gap-2 shrink-0" onClick={downloadApiDoc}>
          <Download size={16} /> Doc API
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary" size={24} /></div>
      ) : plugins.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-12">Aucun plugin configuré</p>
      ) : (
        <div className="space-y-3">
          {plugins.map(p => (
            <div
              key={p.id}
              className="p-4 rounded-xl bg-card border border-border hover:border-primary/30 transition-all cursor-pointer"
              onClick={() => openPlugin(p)}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Puzzle size={16} className="text-primary shrink-0" />
                  <span className="text-sm font-semibold text-foreground truncate">{p.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!isReadOnly && (
                    <button
                      onClick={e => { e.stopPropagation(); togglePlugin(p); }}
                      className={`p-1 rounded ${p.is_active ? "text-green-500" : "text-muted-foreground"}`}
                    >
                      {p.is_active ? <Power size={16} /> : <PowerOff size={16} />}
                    </button>
                  )}
                  <ChevronRight size={16} className="text-muted-foreground" />
                </div>
              </div>
              {p.description && <p className="text-xs text-muted-foreground mb-2 line-clamp-1">{p.description}</p>}
              <div className="flex items-center gap-3">
                <Badge variant="outline" className="text-[10px]">{p.plugin_type}</Badge>
                {p.webhook_count > 0 && <span className="text-[10px] text-muted-foreground flex items-center gap-1"><Webhook size={10} />{p.webhook_count}</span>}
                {p.api_key_count > 0 && <span className="text-[10px] text-muted-foreground flex items-center gap-1"><Key size={10} />{p.api_key_count}</span>}
                <Badge variant={p.is_active ? "default" : "secondary"} className="text-[10px] ml-auto">
                  {p.is_active ? "Actif" : "Inactif"}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Nouveau plugin</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Nom</Label>
              <Input value={createName} onChange={e => setCreateName(e.target.value)} placeholder="Mon plugin" className="mt-1" />
            </div>
            <div>
              <Label className="text-xs">Description</Label>
              <Textarea value={createDesc} onChange={e => setCreateDesc(e.target.value)} placeholder="Ce que fait ce plugin..." className="mt-1" rows={2} />
            </div>
            <div>
              <Label className="text-xs">Type</Label>
              <Select value={createType} onValueChange={setCreateType}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="webhook">Webhook</SelectItem>
                  <SelectItem value="api">API</SelectItem>
                  <SelectItem value="widget">Widget</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button className="w-full" disabled={!createName.trim() || saving} onClick={handleCreate}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : "Créer"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminPlugins;
