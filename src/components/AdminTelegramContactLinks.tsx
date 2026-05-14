import { useEffect, useState } from "react";
import { ArrowLeft, Link2, Plus, Trash2, Save, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface ContactLink {
  id?: string;
  label: string;
  telegram_url: string;
  category_ids: string[];
  sort_order: number;
  is_active: boolean;
}

interface Category {
  id: string;
  name: string;
}

const empty = (): ContactLink => ({
  label: "",
  telegram_url: "",
  category_ids: [],
  sort_order: 0,
  is_active: true,
});

const AdminTelegramContactLinks = ({ onBack }: { onBack: () => void }) => {
  const [links, setLinks] = useState<ContactLink[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ContactLink | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const token = localStorage.getItem("plugs_market_token");
    const [{ data }, { data: shop }] = await Promise.all([
      supabase.functions.invoke("admin-telegram", {
        body: { action: "list_contact_links", session_token: token },
      }),
      supabase.functions.invoke("admin-shop", {
        body: { action: "get_public_shop_data" },
      }),
    ]);
    setLinks(data?.links || []);
    const cats = (shop?.categories || []).map((c: any) => ({ id: c.id, name: c.name }));
    setCategories(cats);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!editing) return;
    if (!editing.label.trim() || !editing.telegram_url.trim()) {
      toast.error("Libellé et URL requis");
      return;
    }
    setSaving(true);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-telegram", {
      body: { action: "upsert_contact_link", session_token: token, ...editing },
    });
    setSaving(false);
    if (error || !data?.success) {
      toast.error(data?.error || "Erreur");
      return;
    }
    toast.success("Lien enregistré");
    setEditing(null);
    load();
  };

  const remove = async (id?: string) => {
    if (!id) return;
    if (!confirm("Supprimer ce lien ?")) return;
    const token = localStorage.getItem("plugs_market_token");
    const { data } = await supabase.functions.invoke("admin-telegram", {
      body: { action: "delete_contact_link", session_token: token, id },
    });
    if (data?.success) {
      toast.success("Supprimé");
      load();
    } else {
      toast.error(data?.error || "Erreur");
    }
  };

  const toggleCat = (catId: string) => {
    if (!editing) return;
    setEditing({
      ...editing,
      category_ids: editing.category_ids.includes(catId)
        ? editing.category_ids.filter((c) => c !== catId)
        : [...editing.category_ids, catId],
    });
  };

  return (
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Link2 className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Liens de contact</h2>
        {!editing && (
          <Button size="sm" onClick={() => setEditing(empty())} className="gap-1">
            <Plus size={14} /> Nouveau
          </Button>
        )}
      </div>

      {editing ? (
        <div className="space-y-4 p-4 rounded-xl bg-card border border-border">
          <div>
            <Label className="text-xs">Libellé</Label>
            <Input
              value={editing.label}
              onChange={(e) => setEditing({ ...editing, label: e.target.value })}
              placeholder="Ex: Contact MEET-UP Paris"
              className="mt-1"
            />
          </div>
          <div>
            <Label className="text-xs">URL Telegram</Label>
            <Input
              value={editing.telegram_url}
              onChange={(e) => setEditing({ ...editing, telegram_url: e.target.value })}
              placeholder="https://t.me/votre_pseudo"
              className="mt-1"
            />
          </div>
          <div>
            <Label className="text-xs">Catégories assignées</Label>
            <p className="text-[11px] text-muted-foreground mb-2">
              Le bouton « Commander via Telegram » du panier ouvrira ce lien lorsque les produits MEET-UP correspondent à au moins une de ces catégories.
            </p>
            <div className="space-y-1.5 max-h-64 overflow-y-auto rounded-lg border border-border p-2">
              {categories.length === 0 ? (
                <p className="text-xs text-muted-foreground p-2">Aucune catégorie</p>
              ) : categories.map((c) => (
                <label key={c.id} className="flex items-center gap-2 cursor-pointer p-1.5 rounded hover:bg-secondary/50">
                  <Checkbox
                    checked={editing.category_ids.includes(c.id)}
                    onCheckedChange={() => toggleCat(c.id)}
                  />
                  <span className="text-sm text-foreground">{c.name}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <Label className="text-xs">Ordre</Label>
              <Input
                type="number"
                value={editing.sort_order}
                onChange={(e) => setEditing({ ...editing, sort_order: parseInt(e.target.value) || 0 })}
                className="mt-1"
              />
            </div>
            <div className="flex items-center gap-2 pt-5">
              <Switch
                checked={editing.is_active}
                onCheckedChange={(v) => setEditing({ ...editing, is_active: v })}
              />
              <Label className="text-xs">Actif</Label>
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={save} disabled={saving} className="flex-1 gap-1">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              Enregistrer
            </Button>
            <Button variant="outline" onClick={() => setEditing(null)}>Annuler</Button>
          </div>
        </div>
      ) : loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-muted-foreground" /></div>
      ) : links.length === 0 ? (
        <p className="text-center text-muted-foreground text-sm py-10">
          Aucun lien — créez-en un pour permettre le « Commander via Telegram » sur les paniers MEET-UP.
        </p>
      ) : (
        <div className="space-y-2">
          {links.map((link) => (
            <div key={link.id} className="p-3 rounded-xl bg-card border border-border">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground truncate">{link.label}</span>
                    {!link.is_active && <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">Inactif</span>}
                  </div>
                  <a href={link.telegram_url} target="_blank" rel="noreferrer" className="text-xs text-primary truncate block">{link.telegram_url}</a>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {link.category_ids.length === 0
                      ? "Aucune catégorie assignée"
                      : `${link.category_ids.length} catégorie(s) : ${categories.filter((c) => link.category_ids.includes(c.id)).map((c) => c.name).join(", ")}`}
                  </p>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <Button size="sm" variant="outline" onClick={() => setEditing(link)}>Modifier</Button>
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={() => remove(link.id)}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminTelegramContactLinks;
