import { useEffect, useState } from "react";
import { ArrowLeft, PlugZap, Loader2, Save, Trash2, CheckCircle2, XCircle, Plus, Wallet, RefreshCw, Send, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getAdminFunctionErrorMessage } from "@/lib/adminFunctionErrors";

export type ResellerSource = {
  id: string;
  label: string;
  base_url: string;
  key_prefix: string | null;
  is_active: boolean;
  default_markup_percent: number;
  last_sync_at: string | null;
  payout_enabled?: boolean;
  payout_addresses?: Record<string, string> | null;
  payout_addresses_synced_at?: string | null;
  payout_max_eur?: number;
};

type Payout = {
  id: string;
  order_id: string;
  source_label: string | null;
  amount_eur: number;
  currency: string | null;
  destination_address: string | null;
  crypto_amount: number | null;
  fee_eur: number | null;
  txid: string | null;
  status: string;
  error: string | null;
  created_at: string;
  sent_at: string | null;
};

export const callReseller = async (action: string, payload: Record<string, unknown> = {}) => {
  const session_token = localStorage.getItem("plugs_market_token");
  const { data, error } = await supabase.functions.invoke("admin-reseller-import", {
    body: { action, session_token, ...payload },
  });
  const message = await getAdminFunctionErrorMessage(data, error, "Action impossible");
  if (message) throw new Error(message);
  return data as any;
};

const callPayout = async (action: string, payload: Record<string, unknown> = {}) => {
  const session_token = localStorage.getItem("plugs_market_token");
  const { data, error } = await supabase.functions.invoke("reseller-payout", {
    body: { action, session_token, ...payload },
  });
  const message = await getAdminFunctionErrorMessage(data, error, "Action impossible");
  if (message) throw new Error(message);
  return data as any;
};

const PAYOUT_STATUS: Record<string, { label: string; className: string }> = {
  pending: { label: "En attente", className: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  processing: { label: "En cours", className: "bg-sky-500/15 text-sky-400 border-sky-500/30" },
  sent: { label: "Envoyé", className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  failed: { label: "Échec", className: "bg-destructive/15 text-destructive border-destructive/30" },
  manual: { label: "Validation requise", className: "bg-fuchsia-500/15 text-fuchsia-400 border-fuchsia-500/30" },
  skipped: { label: "Annulé", className: "bg-muted text-muted-foreground border-border" },
};


const AdminResellerSource = ({ onBack }: { onBack: () => void }) => {
  const [sources, setSources] = useState<ResellerSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [payoutBusy, setPayoutBusy] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);

  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [markup, setMarkup] = useState("30");

  const load = async () => {
    setLoading(true);
    try {
      const d = await callReseller("source_list");
      setSources(d.sources || []);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const loadPayouts = async () => {
    try {
      const d = await callPayout("list");
      setPayouts(d.payouts || []);
    } catch {
      /* silencieux : la section reste vide */
    }
  };

  useEffect(() => { load(); loadPayouts(); }, []);

  const togglePayout = async (s: ResellerSource, enabled: boolean) => {
    setSources((prev) => prev.map((x) => (x.id === s.id ? { ...x, payout_enabled: enabled } : x)));
    try {
      await callReseller("source_save", {
        id: s.id,
        label: s.label,
        base_url: s.base_url,
        default_markup_percent: s.default_markup_percent,
        is_active: s.is_active,
        payout_enabled: enabled,
      });
      toast.success(enabled ? "Paiement automatique activé" : "Paiement automatique désactivé");
      if (enabled && !s.payout_addresses?.btc && !s.payout_addresses?.ltc && !s.payout_addresses?.eth) {
        await syncAddresses(s);
      }
    } catch (e: any) {
      toast.error(e.message);
      setSources((prev) => prev.map((x) => (x.id === s.id ? { ...x, payout_enabled: !enabled } : x)));
    }
  };

  const updateMaxEur = async (s: ResellerSource, value: number) => {
    try {
      await callReseller("source_save", {
        id: s.id,
        label: s.label,
        base_url: s.base_url,
        default_markup_percent: s.default_markup_percent,
        is_active: s.is_active,
        payout_max_eur: value,
      });
      setSources((prev) => prev.map((x) => (x.id === s.id ? { ...x, payout_max_eur: value } : x)));
      toast.success("Plafond mis à jour");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const syncAddresses = async (s: ResellerSource) => {
    setSyncing(s.id);
    try {
      const d = await callPayout("sync_addresses", { source_id: s.id });
      setSources((prev) =>
        prev.map((x) =>
          x.id === s.id
            ? { ...x, payout_addresses: d.addresses, payout_addresses_synced_at: new Date().toISOString() }
            : x,
        ),
      );
      toast.success(`Adresses récupérées : ${Object.keys(d.addresses || {}).join(", ").toUpperCase()}`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSyncing(null);
    }
  };

  const retryPayout = async (p: Payout) => {
    setPayoutBusy(p.id);
    try {
      const d = await callPayout("retry", { id: p.id });
      toast[d.success ? "success" : "error"](d.message || "Traitement terminé");
      await loadPayouts();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setPayoutBusy(null);
    }
  };

  const cancelPayout = async (p: Payout) => {
    if (!confirm("Annuler ce paiement fournisseur ?")) return;
    setPayoutBusy(p.id);
    try {
      await callPayout("cancel", { id: p.id });
      await loadPayouts();
      toast.success("Paiement annulé");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setPayoutBusy(null);
    }
  };


  const handleSave = async () => {
    if (!label.trim() || !url.trim() || !apiKey.trim()) {
      toast.error("Nom, URL et clé API requis");
      return;
    }
    setSaving(true);
    try {
      await callReseller("source_save", {
        label: label.trim(),
        base_url: url.trim(),
        api_key: apiKey.trim(),
        default_markup_percent: Number(markup) || 0,
      });
      setLabel(""); setUrl(""); setApiKey("");
      await load();
      toast.success("Fournisseur enregistré");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const test = async (s: ResellerSource) => {
    setTesting(s.id);
    try {
      const d = await callReseller("test_connection", { id: s.id });
      setResults((p) => ({
        ...p,
        [s.id]: d.ok
          ? { ok: true, text: `Connecté à « ${d.shop?.name ?? "Boutique"} » — remise ${d.key?.discount_percent ?? 0}%` }
          : { ok: false, text: d.message || "Connexion impossible" },
      }));
    } catch (e: any) {
      setResults((p) => ({ ...p, [s.id]: { ok: false, text: e.message } }));
    } finally {
      setTesting(null);
    }
  };

  const remove = async (s: ResellerSource) => {
    if (!confirm(`Supprimer le fournisseur « ${s.label} » ?`)) return;
    try {
      await callReseller("source_delete", { id: s.id });
      setSources((prev) => prev.filter((x) => x.id !== s.id));
      toast.success("Fournisseur supprimé");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const updateMarkup = async (s: ResellerSource, value: number) => {
    try {
      await callReseller("source_save", {
        id: s.id,
        label: s.label,
        base_url: s.base_url,
        default_markup_percent: value,
        is_active: s.is_active,
      });
      setSources((prev) => prev.map((x) => (x.id === s.id ? { ...x, default_markup_percent: value } : x)));
      toast.success("Marge par défaut mise à jour");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <PlugZap className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Clé API Revendeur</h2>
      </div>

      <Card className="p-4 mb-6 space-y-3 bg-card/60">
        <div className="flex items-center gap-2">
          <Plus size={16} className="text-primary" />
          <h3 className="font-semibold text-sm">Ajouter une boutique fournisseur</h3>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Nom du fournisseur</Label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="ex: Plugs Market" />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Endpoint API du fournisseur</Label>
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://xxxx.supabase.co/functions/v1/reseller-api"
          />
          <p className="text-[10px] text-muted-foreground">
            Fourni par le fournisseur dans son panel : Boutique → Paramètres → API Reseller.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Clé API revendeur</Label>
          <Input
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="rsk_live_…"
            autoComplete="off"
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Marge par défaut (%)</Label>
          <Input type="number" min="0" max="500" value={markup} onChange={(e) => setMarkup(e.target.value)} />
        </div>

        <Button className="w-full gap-2" onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
          Enregistrer
        </Button>
      </Card>

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
      ) : sources.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-8">Aucun fournisseur configuré.</p>
      ) : (
        <div className="space-y-3">
          {sources.map((s) => {
            const r = results[s.id];
            return (
              <Card key={s.id} className="p-4 space-y-3 bg-card/60">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{s.label}</p>
                    <code className="text-[10px] text-muted-foreground break-all">{s.base_url}</code>
                  </div>
                  <Badge variant={s.is_active ? "default" : "secondary"} className="text-[10px] shrink-0">
                    {s.key_prefix ?? "clé"}…
                  </Badge>
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px]">Marge par défaut (%)</Label>
                  <Input
                    type="number"
                    min="0"
                    max="500"
                    defaultValue={s.default_markup_percent}
                    onBlur={(e) => {
                      const v = Number(e.target.value) || 0;
                      if (v !== Number(s.default_markup_percent)) updateMarkup(s, v);
                    }}
                    className="h-8"
                  />
                </div>

                <div className="rounded-lg border border-border/60 bg-background/40 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Wallet size={14} className="text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">Paiement auto du fournisseur</p>
                        <p className="text-[10px] text-muted-foreground">
                          Envoi crypto du prix d'achat dès qu'une commande passe en « livrée »
                        </p>
                      </div>
                    </div>
                    <Switch
                      checked={!!s.payout_enabled}
                      onCheckedChange={(v) => togglePayout(s, v)}
                    />
                  </div>

                  {s.payout_enabled && (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {(["btc", "ltc", "eth"] as const).map((c) =>
                          s.payout_addresses?.[c] ? (
                            <Badge key={c} variant="outline" className="text-[9px] font-mono gap-1">
                              {c.toUpperCase()} {String(s.payout_addresses[c]).slice(0, 8)}…
                            </Badge>
                          ) : null,
                        )}
                        {!s.payout_addresses || Object.keys(s.payout_addresses).length === 0 ? (
                          <span className="text-[10px] text-muted-foreground">Aucune adresse récupérée</span>
                        ) : null}
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[10px]">Plafond auto par paiement (€)</Label>
                        <Input
                          type="number"
                          min="0"
                          max="100000"
                          defaultValue={s.payout_max_eur ?? 500}
                          onBlur={(e) => {
                            const v = Number(e.target.value) || 0;
                            if (v !== Number(s.payout_max_eur ?? 500)) updateMaxEur(s, v);
                          }}
                          className="h-8"
                        />
                        <p className="text-[10px] text-muted-foreground">
                          Au-delà, le paiement attend une validation manuelle.
                        </p>
                      </div>

                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full gap-1.5 h-8"
                        onClick={() => syncAddresses(s)}
                        disabled={syncing === s.id}
                      >
                        {syncing === s.id ? <Loader2 className="animate-spin" size={13} /> : <RefreshCw size={13} />}
                        Synchroniser les adresses crypto
                      </Button>
                    </>
                  )}
                </div>

                {r && (
                  <p className={`text-[11px] flex items-center gap-1 ${r.ok ? "text-emerald-400" : "text-destructive"}`}>
                    {r.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />} {r.text}
                  </p>
                )}


                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => test(s)} disabled={testing === s.id}>
                    {testing === s.id ? <Loader2 className="animate-spin mr-1" size={13} /> : null}
                    Tester la connexion
                  </Button>
                  <Button variant="outline" size="sm" className="text-destructive gap-1" onClick={() => remove(s)}>
                    <Trash2 size={13} />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="mt-8 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Send size={16} className="text-primary" />
            <h3 className="font-semibold text-sm">Paiements fournisseurs</h3>
          </div>
          <Button variant="ghost" size="sm" className="gap-1.5 h-8" onClick={loadPayouts}>
            <RefreshCw size={13} /> Actualiser
          </Button>
        </div>

        {payouts.length === 0 ? (
          <p className="text-center text-xs text-muted-foreground py-6">Aucun paiement fournisseur pour le moment.</p>
        ) : (
          payouts.map((p) => {
            const st = PAYOUT_STATUS[p.status] ?? PAYOUT_STATUS.pending;
            return (
              <Card key={p.id} className="p-3 space-y-2 bg-card/60">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {p.source_label || "Fournisseur"} — {Number(p.amount_eur).toFixed(2)}€
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Commande #{p.order_id.slice(0, 8)} · {new Date(p.created_at).toLocaleString("fr-FR")}
                    </p>
                  </div>
                  <Badge variant="outline" className={`text-[9px] shrink-0 ${st.className}`}>{st.label}</Badge>
                </div>

                {p.txid && (
                  <p className="text-[10px] font-mono break-all text-muted-foreground">
                    {p.currency?.toUpperCase()} {p.crypto_amount} → {p.destination_address?.slice(0, 14)}…
                    <br />
                    tx {p.txid}
                    {p.fee_eur != null ? ` · frais ~${Number(p.fee_eur).toFixed(2)}€` : ""}
                  </p>
                )}

                {p.error && <p className="text-[10px] text-destructive">{p.error}</p>}

                {p.status !== "sent" && p.status !== "skipped" && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      className="flex-1 gap-1.5 h-8"
                      onClick={() => retryPayout(p)}
                      disabled={payoutBusy === p.id}
                    >
                      {payoutBusy === p.id ? <Loader2 className="animate-spin" size={13} /> : <Send size={13} />}
                      Envoyer maintenant
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive gap-1 h-8"
                      onClick={() => cancelPayout(p)}
                      disabled={payoutBusy === p.id}
                    >
                      <Ban size={13} />
                    </Button>
                  </div>
                )}
              </Card>
            );
          })
        )}
      </div>
    </div>

  );
};

export default AdminResellerSource;
