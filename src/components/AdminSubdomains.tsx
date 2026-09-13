import { useEffect, useState } from "react";
import { ArrowLeft, Globe2, Plus, RefreshCw, Trash2, Loader2, ShieldCheck, TriangleAlert, ExternalLink, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { adminSubdomainsInvoke } from "@/lib/subdomains/subdomains-client";
import { adminPagesInvoke } from "@/lib/pages/pages-admin-client";
import { SITE_ROUTES } from "@/lib/subdomains/site-routes";

import { supabase } from "@/integrations/supabase/client";

interface Subdomain {
  id: string;
  slug: string;
  label: string;
  mode: "home" | "page" | "route" | "menu" | "redirect";
  target_page_slug: string | null;
  target_menu_id: string | null;
  theme_key: string | null;
  redirect_url: string | null;
  is_active: boolean;
  visits: number;
  created_at: string;
}

type DnsStatus = {
  configured: boolean;
  domain: string;
  zone: { id: string; name: string } | null;
  wildcard: { type: string; content: string; proxied: boolean } | null;
  error: string | null;
} | null;

const MODE_LABELS: Record<string, string> = {
  home: "Accueil du site",
  route: "Page du site",
  page: "Page personnalisée",
  menu: "Menu du catalogue",
  redirect: "Redirection",
};


const emptyForm = {
  id: "",
  slug: "",
  label: "",
  mode: "home" as Subdomain["mode"],
  target_page_slug: "",
  target_menu_id: "",
  theme_key: "__default__",
  redirect_url: "",
  is_active: true,
};

const AdminSubdomains = ({ onBack }: { onBack: () => void }) => {
  const token = (() => { try { return localStorage.getItem("plugs_market_token"); } catch { return null; } })();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [items, setItems] = useState<Subdomain[]>([]);
  const [domain, setDomain] = useState("");
  const [dns, setDns] = useState<DnsStatus>(null);
  const [pages, setPages] = useState<{ slug: string; title: string }[]>([]);
  const [menus, setMenus] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState({ ...emptyForm });
  const [showForm, setShowForm] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await adminSubdomainsInvoke({ body: { action: "list", session_token: token } });
    if (error || !data?.success) toast.error(error?.message || data?.error || "Chargement impossible");
    else {
      setItems(data.subdomains ?? []);
      setDomain(data.domain ?? "");
    }
    setLoading(false);
  };

  const loadDns = async () => {
    const { data } = await adminSubdomainsInvoke({ body: { action: "dns_status", session_token: token } });
    if (data?.success) setDns(data as DnsStatus);
  };

  useEffect(() => {
    void load();
    void loadDns();
    void (async () => {
      const { data } = await adminPagesInvoke({ body: { action: "list_public_pages" } });
      if (data?.success) setPages((data.pages ?? []).map((p: any) => ({ slug: p.slug, title: p.title })));
      const { data: cats } = await supabase.from("categories").select("id, name").order("sort_order");
      setMenus((cats ?? []).map((c: any) => ({ id: c.id, name: c.name })));
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (): Promise<void> => {
    setSaving(true);
    const { data, error } = await adminSubdomainsInvoke({
      body: {
        action: form.id ? "update" : "create",
        session_token: token,
        ...form,
        theme_key: form.theme_key === "__default__" ? null : form.theme_key,
      },
    });
    setSaving(false);
    if (error || !data?.success) { toast.error(error?.message || data?.error || "Enregistrement impossible"); return; }
    toast.success(form.id ? "Sous-domaine mis à jour" : "Sous-domaine créé");
    setShowForm(false);
    setForm({ ...emptyForm });
    void load();
  };

  const toggle = async (item: Subdomain): Promise<void> => {
    const { data } = await adminSubdomainsInvoke({
      body: { action: "toggle", session_token: token, id: item.id, is_active: !item.is_active },
    });
    if (!data?.success) { toast.error(data?.error || "Action impossible"); return; }
    setItems((prev) => prev.map((s) => (s.id === item.id ? { ...s, is_active: !s.is_active } : s)));
  };

  const remove = async (item: Subdomain): Promise<void> => {
    if (!confirm(`Supprimer le sous-domaine ${item.slug}.${domain} ?`)) return;
    const { data } = await adminSubdomainsInvoke({ body: { action: "delete", session_token: token, id: item.id } });
    if (!data?.success) { toast.error(data?.error || "Suppression impossible"); return; }
    toast.success("Sous-domaine supprimé");
    setItems((prev) => prev.filter((s) => s.id !== item.id));
  };

  const repair = async (): Promise<void> => {
    if (!confirm("Créer ou corriger l'enregistrement DNS joker chez Cloudflare ?")) return;
    setRepairing(true);
    const { data, error } = await adminSubdomainsInvoke({
      body: { action: "dns_repair", session_token: token, origin_host: window.location.host },
    });
    setRepairing(false);
    if (error || !data?.success) { toast.error(error?.message || data?.error || "Réparation impossible"); return; }
    toast.success(data.created ? "Enregistrement joker créé" : data.updated ? "Enregistrement joker corrigé" : "Déjà conforme");
    void loadDns();
  };

  const edit = (item: Subdomain) => {
    setForm({
      id: item.id,
      slug: item.slug,
      label: item.label || "",
      mode: item.mode,
      target_page_slug: item.target_page_slug || "",
      target_menu_id: item.target_menu_id || "",
      theme_key: item.theme_key || "__default__",
      redirect_url: item.redirect_url || "",
      is_active: item.is_active,
    });
    setShowForm(true);
  };

  const relayOk = Boolean(dns?.wildcard?.proxied);

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
        <Globe2 className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Sous-domaines</h2>
        <Button variant="ghost" size="icon" className="ml-auto" onClick={() => { void load(); void loadDns(); }}>
          <RefreshCw size={18} />
        </Button>
      </div>

      {/* État du relais */}
      <div className="glass-card rounded-2xl p-4 mb-5 border border-border/50">
        <div className="flex items-start gap-3">
          {relayOk ? <ShieldCheck className="text-primary shrink-0" size={20} /> : <TriangleAlert className="text-amber-400 shrink-0" size={20} />}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold">{relayOk ? "Relais actif" : "Relais incomplet"}</p>
            <p className="text-xs text-muted-foreground break-words">
              {dns?.error
                ? dns.error
                : relayOk
                  ? `Tous les sous-domaines de ${dns?.domain} sont servis automatiquement.`
                  : "L'enregistrement joker est absent : les nouveaux sous-domaines ne répondront pas."}
            </p>
            {!relayOk && (
              <Button size="sm" className="mt-3" onClick={repair} disabled={repairing}>
                {repairing ? <Loader2 className="mr-2 animate-spin" size={14} /> : null}
                Réparer le relais
              </Button>
            )}
          </div>
        </div>
      </div>

      {!showForm && (
        <Button className="w-full mb-5" onClick={() => { setForm({ ...emptyForm }); setShowForm(true); }}>
          <Plus size={16} className="mr-2" /> Nouveau sous-domaine
        </Button>
      )}

      {showForm && (
        <div className="glass-card rounded-2xl p-4 mb-5 space-y-4 border border-border/50">
          <div>
            <Label className="text-xs">Nom du sous-domaine</Label>
            <div className="flex items-center gap-2">
              <Input
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                placeholder="vip"
                disabled={Boolean(form.id)}
              />
              <span className="text-sm text-muted-foreground whitespace-nowrap">.{domain || "…"}</span>
            </div>
          </div>

          <div>
            <Label className="text-xs">Libellé interne</Label>
            <Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Accès VIP" />
          </div>

          <div>
            <Label className="text-xs">Contenu affiché</Label>
            <Select
              value={form.mode}
              onValueChange={(v) => setForm({ ...form, mode: v as Subdomain["mode"], target_page_slug: "" })}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(MODE_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {form.mode === "route" && (
            <div>
              <Label className="text-xs">Page du site à ouvrir</Label>
              <Select value={form.target_page_slug} onValueChange={(v) => setForm({ ...form, target_page_slug: v })}>
                <SelectTrigger><SelectValue placeholder="Choisir une page" /></SelectTrigger>
                <SelectContent>
                  {SITE_ROUTES.map((r) => <SelectItem key={r.path} value={r.path}>{r.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          {form.mode === "page" && (
            <div>
              <Label className="text-xs">Page à ouvrir</Label>
              <Select value={form.target_page_slug} onValueChange={(v) => setForm({ ...form, target_page_slug: v })}>
                <SelectTrigger><SelectValue placeholder="Choisir une page" /></SelectTrigger>
                <SelectContent>
                  {pages.map((p) => <SelectItem key={p.slug} value={p.slug}>{p.title || p.slug}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}


          {form.mode === "menu" && (
            <div>
              <Label className="text-xs">Menu du catalogue</Label>
              <Select value={form.target_menu_id} onValueChange={(v) => setForm({ ...form, target_menu_id: v })}>
                <SelectTrigger><SelectValue placeholder="Choisir un menu" /></SelectTrigger>
                <SelectContent>
                  {menus.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          {form.mode === "redirect" && (
            <div>
              <Label className="text-xs">Adresse de destination</Label>
              <Input value={form.redirect_url} onChange={(e) => setForm({ ...form, redirect_url: e.target.value })} placeholder="https://…" />
            </div>
          )}

          <div>
            <Label className="text-xs">Apparence imposée</Label>
            <Select value={form.theme_key} onValueChange={(v) => setForm({ ...form, theme_key: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">Apparence du site</SelectItem>
                <SelectItem value="neon">Néon</SelectItem>
                <SelectItem value="minimal">Minimal</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between">
            <Label className="text-xs">Actif</Label>
            <Switch checked={form.is_active} onCheckedChange={(v) => setForm({ ...form, is_active: v })} />
          </div>

          <div className="flex gap-2">
            <Button className="flex-1" onClick={submit} disabled={saving || !form.slug}>
              {saving ? <Loader2 className="mr-2 animate-spin" size={14} /> : null}
              {form.id ? "Enregistrer" : "Créer"}
            </Button>
            <Button variant="ghost" onClick={() => { setShowForm(false); setForm({ ...emptyForm }); }}>Annuler</Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>
      ) : items.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-8">Aucun sous-domaine pour le moment.</p>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="glass-card rounded-2xl p-4 border border-border/50">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm truncate">
                    {item.slug}.{domain}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {item.label ? `${item.label} · ` : ""}{MODE_LABELS[item.mode]} · {item.visits} visite{item.visits > 1 ? "s" : ""}
                  </p>
                </div>
                <Switch checked={item.is_active} onCheckedChange={() => toggle(item)} />
              </div>
              <div className="flex gap-2 mt-3">
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => edit(item)}>
                  <Pencil size={14} className="mr-1" /> Modifier
                </Button>
                <Button size="sm" variant="secondary" asChild>
                  <a href={`https://${item.slug}.${domain}`} target="_blank" rel="noreferrer"><ExternalLink size={14} /></a>
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => remove(item)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminSubdomains;
