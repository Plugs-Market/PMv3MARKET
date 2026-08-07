import { useEffect, useState } from "react";
import { ArrowLeft, Link2, Plus, Trash2, Save, Loader2, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import AdminFixedPage from "@/components/AdminFixedPage";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import AdminMeetupOrderFormDialog from "@/components/AdminMeetupOrderFormDialog";
import { shopInvoke } from "@/lib/shop/shop-admin-client";

type Platform = "telegram" | "potato" | "signal" | "session" | "whatsapp";

const PLATFORMS: { value: Platform; label: string; placeholder: string }[] = [
  { value: "telegram", label: "Telegram", placeholder: "https://t.me/votre_pseudo" },
  { value: "potato", label: "Potato", placeholder: "https://chat.potato.im/votre_pseudo" },
  { value: "signal", label: "Signal", placeholder: "https://signal.me/#p/+33XXXXXXXXX" },
  { value: "session", label: "Session", placeholder: "ID Session (05...)" },
  { value: "whatsapp", label: "WhatsApp", placeholder: "https://wa.me/33XXXXXXXXX" },
];

interface ContactLink {
  id?: string;
  label: string;
  telegram_url: string;
  platform: Platform;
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
  platform: "telegram",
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
  const [ticketEnabled, setTicketEnabled] = useState(true);
  const [savingTicket, setSavingTicket] = useState(false);
  const [formDialog, setFormDialog] = useState<"MEET-UP" | "LIVRAISON" | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const [{ data }, { data: shop }, { data: setting }] = await Promise.all([
        supabase.functions.invoke("admin-telegram", {
          body: { action: "list_contact_links", session_token: token },
        }),
        shopInvoke({
          body: { action: "get_public_shop_data" },
        }),
        supabase.functions.invoke("admin-telegram", {
          body: { action: "get_meetup_ticket_setting", session_token: token },
        }),
      ]);
      setLinks((data?.links || []).map((l: any) => ({ ...l, platform: (l.platform as Platform) || "telegram" })));
      const cats = (shop?.categories || []).map((c: any) => ({ id: c.id, name: c.name }));
      setCategories(cats);
      setTicketEnabled(setting?.enabled !== false);
    } catch (e: any) {
      console.error("AdminTelegramContactLinks load error:", e);
      toast.error("Erreur de chargement");
    } finally {
      setLoading(false);
    }
  };


  const toggleTicketEnabled = async (v: boolean) => {
    setSavingTicket(true);
    const prev = ticketEnabled;
    setTicketEnabled(v);
    const token = localStorage.getItem("plugs_market_token");
    const { data, error } = await supabase.functions.invoke("admin-telegram", {
      body: { action: "set_meetup_ticket_setting", session_token: token, enabled: v },
    });
    setSavingTicket(false);
    if (error || !data?.success) {
      setTicketEnabled(prev);
      toast.error(data?.error || "Erreur");
    } else {
      toast.success(v ? "Bouton ticket activé" : "Bouton ticket désactivé");
    }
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

  const platformLabel = (p?: Platform) =>
    PLATFORMS.find((x) => x.value === (p || "telegram"))?.label || "Telegram";

  const currentPlatform = editing
    ? PLATFORMS.find((p) => p.value === editing.platform) || PLATFORMS[0]
    : PLATFORMS[0];

  return (
    <AdminFixedPage
      header={
        <div className="flex items-center gap-3">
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
      }
    >

      {!editing && (
        <div className="mb-4 p-3 rounded-xl bg-card border border-border flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground">Bouton « Créer le ticket de vérification »</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              Affiche le bouton de ticket interne MEET-UP dans le panier. Lorsqu'il est désactivé, les utilisateurs ne peuvent plus créer ce ticket pour les commandes MEET-UP ; les tickets pour les commandes postales (et autres) restent disponibles.
            </p>
          </div>
          <Switch
            checked={ticketEnabled}
            disabled={savingTicket || loading}
            onCheckedChange={toggleTicketEnabled}
          />
        </div>
      )}

      {!editing && (
        <div className="mb-4 p-3 rounded-xl bg-card border border-border space-y-2">
          <div>
            <p className="text-sm font-semibold text-foreground flex items-center gap-2">
              <FileText size={14} className="text-primary" /> Formulaires de commande
            </p>
            <p className="text-[11px] text-muted-foreground mt-1">
              Créez un formulaire personnalisé qui sera affiché au client avant les boutons de contact. Le client devra le remplir avant de pouvoir vous contacter, et les réponses seront ajoutées au message copié.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="outline" size="sm" className="gap-1" onClick={() => setFormDialog("MEET-UP")}>
              <FileText size={12} /> Formulaire MEET-UP
            </Button>
            <Button variant="outline" size="sm" className="gap-1" onClick={() => setFormDialog("LIVRAISON")}>
              <FileText size={12} /> Formulaire LIVRAISON
            </Button>
          </div>
        </div>
      )}

      {formDialog && (
        <AdminMeetupOrderFormDialog
          open={!!formDialog}
          productType={formDialog}
          onClose={() => setFormDialog(null)}
        />
      )}


      {editing ? (
        <div className="space-y-4 p-4 rounded-xl bg-card border border-border">
          <div>
            <Label className="text-xs">Plateforme</Label>
            <Select
              value={editing.platform}
              onValueChange={(v) => setEditing({ ...editing, platform: v as Platform })}
            >
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PLATFORMS.map((p) => (
                  <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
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
            <Label className="text-xs">URL / Identifiant {currentPlatform.label}</Label>
            <Input
              value={editing.telegram_url}
              onChange={(e) => setEditing({ ...editing, telegram_url: e.target.value })}
              placeholder={currentPlatform.placeholder}
              className="mt-1"
            />
          </div>
          <div>
            <Label className="text-xs">Catégories assignées</Label>
            <p className="text-[11px] text-muted-foreground mb-2">
              Le bouton « Commander » du panier ouvrira ce lien lorsque les produits MEET-UP ou LIVRAISON correspondent à au moins une de ces catégories.
            </p>
            <div className="space-y-1.5 max-h-64 overflow-y-auto rounded-lg border border-border p-2">
              {categories.length === 0 ? (
                <p className="text-xs text-muted-foreground p-2">Aucune catégorie</p>
              ) : categories.map((c) => (
                <label key={c.id} className="flex items-center gap-2 cursor-pointer p-1.5 rounded-sm hover:bg-secondary/50">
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
          Aucun lien — créez-en un pour permettre la commande sur les paniers MEET-UP.
        </p>
      ) : (
        <div className="space-y-2">
          {links.map((link) => (
            <div key={link.id} className="p-3 rounded-xl bg-card border border-border">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-foreground truncate">{link.label}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-primary/20 text-primary">{platformLabel(link.platform)}</span>
                    {!link.is_active && <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-muted text-muted-foreground">Inactif</span>}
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
    </AdminFixedPage>
  );
};

export default AdminTelegramContactLinks;
