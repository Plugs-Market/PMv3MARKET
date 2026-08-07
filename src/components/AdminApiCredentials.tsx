import { useEffect, useState } from "react";
import { ArrowLeft, KeyRound, Eye, EyeOff, Save, Trash2, Download, CheckCircle2, XCircle, Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { adminApiCredentialsAction } from "@/lib/credentials/api-credentials-admin.functions";
import { toast } from "sonner";
import { getAdminFunctionErrorMessage } from "@/lib/adminFunctionErrors";

type Item = {
  provider: "bitrefill" | "kinguin" | "cbdeau";
  configured: boolean;
  source: "db" | "env" | "none";
  masked: string | null;
  last_imported_from_env: boolean;
  updated_at: string | null;
};

const LABELS: Record<Item["provider"], { name: string; help: string }> = {
  bitrefill: { name: "Bitrefill", help: "Token Personal (Bearer) ou Business (id:secret)" },
  kinguin: { name: "Kinguin", help: "Clé X-Api-Key de l'API ESA" },
  cbdeau: { name: "CBD'Eau", help: "Clé du flux API-Pro" },
};

const call = async (action: string, payload: Record<string, unknown> = {}) => {
  const session_token = localStorage.getItem("plugs_market_token");
  let data: any = null;
  let error: any = null;
  try {
    data = await adminApiCredentialsAction({ data: { action, session_token, ...payload } });
  } catch (e: any) {
    error = { message: e?.message || "Erreur" };
  }
  const message = await getAdminFunctionErrorMessage(data, error, "Action API impossible");
  if (message) throw new Error(message);
  return data;
};

const AdminApiCredentials = ({ onBack }: { onBack: () => void }) => {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reveal, setReveal] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; msg: string } | undefined>>({});

  const load = async () => {
    setLoading(true);
    try {
      const data = await call("list");
      setItems(data.items || []);
    } catch (e: any) {
      toast.error(e?.message || "Chargement impossible");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const importFromEnv = async () => {
    try {
      const data = await call("import_from_env");
      setItems(data.items || []);
      const count = Object.values(data.imported || {}).filter(Boolean).length;
      toast.success(count > 0 ? `${count} token(s) importé(s) depuis les secrets` : "Aucun token à importer");
    } catch (e: any) {
      toast.error(e?.message || "Import impossible");
    }
  };

  const save = async (provider: Item["provider"]) => {
    const token = drafts[provider]?.trim();
    if (!token) { toast.error("Token vide"); return; }
    setSaving(provider);
    try {
      const data = await call("set", { provider, token });
      setItems(data.items || []);
      setDrafts((d) => ({ ...d, [provider]: "" }));
      setReveal((r) => ({ ...r, [provider]: false }));
      toast.success(`Token ${LABELS[provider].name} enregistré`);
    } catch (e: any) {
      toast.error(e?.message || "Enregistrement impossible");
    } finally {
      setSaving(null);
    }
  };

  const remove = async (provider: Item["provider"]) => {
    if (!confirm(`Supprimer le token ${LABELS[provider].name} ?`)) return;
    setSaving(provider);
    try {
      const data = await call("set", { provider, token: "" });
      setItems(data.items || []);
      toast.success("Token supprimé");
    } catch (e: any) {
      toast.error(e?.message || "Suppression impossible");
    } finally {
      setSaving(null);
    }
  };

  const test = async (provider: Item["provider"]) => {
    setTesting(provider);
    setTestResult((t) => ({ ...t, [provider]: undefined }));
    try {
      const data = await call("test_connection", { provider });
      setTestResult((t) => ({
        ...t,
        [provider]: { ok: !!data.ok, msg: data.ok ? "Connexion réussie" : (data.message || `HTTP ${data.status || "?"}`) },
      }));
    } catch (e: any) {
      setTestResult((t) => ({ ...t, [provider]: { ok: false, msg: e?.message || "Erreur" } }));
    } finally {
      setTesting(null);
    }
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <KeyRound className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Clés API tierces</h2>
      </div>

      <Card className="p-4 mb-4 bg-card/60 border-primary/20">
        <div className="flex items-start gap-3">
          <AlertCircle className="text-primary shrink-0 mt-0.5" size={18} />
          <div className="text-sm text-muted-foreground space-y-2">
            <p>
              Les tokens sont chiffrés <span className="text-foreground font-medium">AES-256-GCM</span> et stockés
              dans la table <code className="text-xs">api_credentials</code> de la base.
            </p>
            <p>
              Les valeurs déjà configurées dans les secrets d'environnement (<code>BITREFILL_API_KEY</code>,
              <code> KINGUIN_API_KEY</code>, <code>CBDEAU_API_KEY</code>) sont importées automatiquement au
              premier accès. Vous pouvez aussi forcer l'import maintenant :
            </p>
            <Button size="sm" variant="outline" onClick={importFromEnv} className="mt-1">
              <Download size={14} className="mr-1.5" /> Importer depuis les secrets
            </Button>
          </div>
        </div>
      </Card>

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
      ) : (
        <div className="space-y-3">
          {items.map((it) => {
            const meta = LABELS[it.provider];
            const result = testResult[it.provider];
            return (
              <Card key={it.provider} className="p-4 space-y-3 bg-card/60">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="font-semibold">{meta.name}</h3>
                    <p className="text-xs text-muted-foreground">{meta.help}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {it.configured ? (
                      <Badge variant="default" className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40">
                        Configuré
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="bg-muted text-muted-foreground">Non configuré</Badge>
                    )}
                    {it.source === "env" && (
                      <Badge variant="outline" className="text-xs">env</Badge>
                    )}
                    {it.last_imported_from_env && it.source === "db" && (
                      <Badge variant="outline" className="text-xs">importé</Badge>
                    )}
                  </div>
                </div>

                {it.masked && (
                  <div className="text-sm flex items-center gap-2 text-muted-foreground">
                    Token actuel : <code className="text-foreground">{it.masked}</code>
                  </div>
                )}

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Input
                      type={reveal[it.provider] ? "text" : "password"}
                      placeholder={it.configured ? "Remplacer par un nouveau token…" : "Coller le token…"}
                      value={drafts[it.provider] || ""}
                      onChange={(e) => setDrafts((d) => ({ ...d, [it.provider]: e.target.value }))}
                      autoComplete="off"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setReveal((r) => ({ ...r, [it.provider]: !r[it.provider] }))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Afficher/masquer"
                    >
                      {reveal[it.provider] ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <Button
                    onClick={() => save(it.provider)}
                    disabled={saving === it.provider || !drafts[it.provider]?.trim()}
                  >
                    {saving === it.provider ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs">
                    {result && (
                      <span className={result.ok ? "text-emerald-400" : "text-destructive"}>
                        {result.ok ? <CheckCircle2 size={12} className="inline mr-1" /> : <XCircle size={12} className="inline mr-1" />}
                        {result.msg}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => test(it.provider)}
                      disabled={!it.configured || testing === it.provider}
                    >
                      {testing === it.provider ? <Loader2 className="animate-spin" size={14} /> : "Tester"}
                    </Button>
                    {it.configured && it.source === "db" && (
                      <Button variant="ghost" size="sm" onClick={() => remove(it.provider)} disabled={saving === it.provider}>
                        <Trash2 size={14} className="text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminApiCredentials;
