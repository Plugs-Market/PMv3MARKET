import { useEffect, useState } from "react";
import { ArrowLeft, Share2, Plus, Trash2, Copy, Check, Loader2, KeyRound, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getAdminFunctionErrorMessage } from "@/lib/adminFunctionErrors";
import { DIRECT_RESELLER_ENDPOINT, buildBrandedResellerEndpoint } from "@/lib/resellerEndpoint";

type ApiKey = {
  id: string;
  label: string;
  key_prefix: string;
  is_active: boolean;
  discount_percent: number;
  allowed_category_ids: string[];
  allowed_ips: string[];
  last_used_at: string | null;
  notes: string | null;
  created_at: string;
};

type Cat = { id: string; name: string };

const call = async (action: string, payload: Record<string, unknown> = {}) => {
  const session_token = localStorage.getItem("plugs_market_token");
  const { data, error } = await supabase.functions.invoke("admin-reseller", {
    body: { action, session_token, ...payload },
  });
  const message = await getAdminFunctionErrorMessage(data, error, "Action impossible");
  if (message) throw new Error(message);
  return data as any;
};

const ENDPOINT = DIRECT_RESELLER_ENDPOINT;

const AdminReseller = ({ onBack }: { onBack: () => void }) => {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [categories, setCategories] = useState<Cat[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [apiBase, setApiBase] = useState<string | null>(null);
  const brandedEndpoint = buildBrandedResellerEndpoint(apiBase);

  const [label, setLabel] = useState("");
  const [discount, setDiscount] = useState("20");
  const [selectedCats, setSelectedCats] = useState<string[]>([]);
  const [notes, setNotes] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const d = await call("list");
      setKeys(d.keys || []);
      setCategories(d.categories || []);
      setApiBase(d.api_base || null);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const copy = async (text: string, id: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
    toast.success("Copié");
  };

  const handleCreate = async () => {
    if (!label.trim()) return toast.error("Nom de la clé requis");
    setCreating(true);
    try {
      const d = await call("create", {
        label: label.trim(),
        discount_percent: Number(discount) || 0,
        allowed_category_ids: selectedCats,
        notes: notes.trim() || null,
      });
      setNewKey(d.api_key);
      setLabel(""); setNotes(""); setSelectedCats([]);
      await load();
      toast.success("Clé revendeur créée");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setCreating(false);
    }
  };

  const toggleActive = async (k: ApiKey) => {
    try {
      await call("update", { id: k.id, is_active: !k.is_active });
      setKeys((prev) => prev.map((x) => (x.id === k.id ? { ...x, is_active: !x.is_active } : x)));
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const remove = async (k: ApiKey) => {
    if (!confirm(`Supprimer définitivement la clé « ${k.label} » ?`)) return;
    try {
      await call("delete", { id: k.id });
      setKeys((prev) => prev.filter((x) => x.id !== k.id));
      toast.success("Clé supprimée");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const updateDiscount = async (k: ApiKey, value: number) => {
    try {
      await call("update", { id: k.id, discount_percent: value });
      setKeys((prev) => prev.map((x) => (x.id === k.id ? { ...x, discount_percent: value } : x)));
      toast.success("Remise mise à jour");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const toggleCat = (id: string) =>
    setSelectedCats((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Share2 className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">API Reseller</h2>
      </div>

      <Card className="p-4 mb-4 bg-card/60 border-primary/20 space-y-3">
        {brandedEndpoint && (
          <div>
            <p className="text-xs text-muted-foreground mb-2">
              Endpoint de marque à communiquer à la boutique revendeuse :
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-[11px] break-all bg-muted/40 rounded-md px-2 py-1.5">
                {brandedEndpoint}
              </code>
              <Button variant="outline" size="icon" onClick={() => copy(brandedEndpoint, "branded")}>
                {copied === "branded" ? <Check size={14} /> : <Copy size={14} />}
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1.5">
              URL basée sur votre domaine (NAME_DOMAINE). Elle ne répond que si votre domaine
              redirige <code>/functions/v1/*</code> vers le backend ; sinon utilisez l'URL directe ci-dessous.
            </p>

          </div>
        )}

        <div>
          <p className="text-xs text-muted-foreground mb-2">
            {brandedEndpoint ? "Endpoint direct (secours) :" : "Endpoint à communiquer à la boutique revendeuse :"}
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-[11px] break-all bg-muted/40 rounded-md px-2 py-1.5">{ENDPOINT}</code>
            <Button variant="outline" size="icon" onClick={() => copy(ENDPOINT, "endpoint")}>
              {copied === "endpoint" ? <Check size={14} /> : <Copy size={14} />}
            </Button>
          </div>
        </div>
      </Card>

      {/* Création */}
      <Card className="p-4 mb-6 space-y-3 bg-card/60">
        <div className="flex items-center gap-2">
          <Plus size={16} className="text-primary" />
          <h3 className="font-semibold text-sm">Nouvelle clé revendeur</h3>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Nom du revendeur</Label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="ex: Boutique Partenaire 74" />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Remise revendeur (%)</Label>
          <Input type="number" min="0" max="95" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          <p className="text-[10px] text-muted-foreground">
            Prix fournisseur = prix public − cette remise. Le revendeur applique ensuite sa propre marge.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Catégories autorisées</Label>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => toggleCat(c.id)}
                className={`text-[11px] px-2 py-1 rounded-md border transition-colors ${
                  selectedCats.includes(c.id)
                    ? "bg-primary/20 border-primary/60 text-primary"
                    : "border-border text-muted-foreground hover:border-primary/40"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-muted-foreground">
            Aucune sélection = tout le catalogue accessible.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Notes (optionnel)</Label>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </div>

        <Button className="w-full gap-2" onClick={handleCreate} disabled={creating}>
          {creating ? <Loader2 className="animate-spin" size={16} /> : <KeyRound size={16} />}
          Générer la clé
        </Button>

        {newKey && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
            <p className="text-[11px] text-amber-300 font-medium">
              Copie cette clé maintenant — elle ne sera plus jamais affichée.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-[11px] break-all bg-background/60 rounded px-2 py-1.5">{newKey}</code>
              <Button variant="outline" size="icon" onClick={() => copy(newKey, "new")}>
                {copied === "new" ? <Check size={14} /> : <Copy size={14} />}
              </Button>
            </div>
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setNewKey(null)}>
              J'ai copié la clé
            </Button>
          </div>
        )}
      </Card>

      {/* Liste */}
      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
      ) : keys.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-8">Aucune clé revendeur pour le moment.</p>
      ) : (
        <div className="space-y-3">
          {keys.map((k) => (
            <Card key={k.id} className="p-4 space-y-3 bg-card/60">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm truncate">{k.label}</p>
                  <code className="text-[11px] text-muted-foreground">{k.key_prefix}…</code>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant={k.is_active ? "default" : "secondary"} className="text-[10px]">
                    {k.is_active ? "Active" : "Révoquée"}
                  </Badge>
                  <Switch checked={k.is_active} onCheckedChange={() => toggleActive(k)} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 items-end">
                <div className="space-y-1">
                  <Label className="text-[10px]">Remise (%)</Label>
                  <Input
                    type="number"
                    min="0"
                    max="95"
                    defaultValue={k.discount_percent}
                    onBlur={(e) => {
                      const v = Number(e.target.value) || 0;
                      if (v !== Number(k.discount_percent)) updateDiscount(k, v);
                    }}
                    className="h-8"
                  />
                </div>
                <div className="text-[10px] text-muted-foreground">
                  <p>{(k.allowed_category_ids?.length || 0) === 0 ? "Tout le catalogue" : `${k.allowed_category_ids.length} catégorie(s)`}</p>
                  <p>{k.last_used_at ? `Utilisée le ${new Date(k.last_used_at).toLocaleDateString("fr-FR")}` : "Jamais utilisée"}</p>
                </div>
              </div>

              {k.notes && <p className="text-[11px] text-muted-foreground italic">{k.notes}</p>}

              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1 gap-1" onClick={() => toggleActive(k)}>
                  <Power size={13} /> {k.is_active ? "Révoquer" : "Réactiver"}
                </Button>
                <Button variant="outline" size="sm" className="text-destructive gap-1" onClick={() => remove(k)}>
                  <Trash2 size={13} /> Supprimer
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminReseller;
