import { useEffect, useState } from "react";
import { ArrowLeft, Bell, RefreshCw, RotateCcw, Save, Send, AlertTriangle, CheckCircle2, Users, Shield, Braces, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface NotifButton {
  text: string;
  url: string;
  type: "miniapp" | "link";
  row: number;
}

interface NotificationItem {
  id: string;
  event_key: string;
  label: string;
  description: string;
  message_template: string;
  default_template?: string;
  buttons?: NotifButton[];
  default_buttons?: NotifButton[];
  is_enabled: boolean;
}

interface LinkStatus {
  linked: boolean;
  admin_username: string | null;
  bot_username: string | null;
  bot_connected: boolean;
}

type VarDef = { name: string; desc: string };

const EVENT_VARIABLES: Record<string, VarDef[]> = {
  // --- Admin ---
  order_created: [
    { name: "username", desc: "Pseudo de l'acheteur" },
    { name: "order_id", desc: "ID complet de la commande" },
    { name: "total", desc: "Montant total en €" },
    { name: "items_count", desc: "Nombre d'articles" },
  ],
  review_created: [
    { name: "username", desc: "Pseudo de l'auteur de l'avis" },
    { name: "product_name", desc: "Nom du produit noté" },
    { name: "rating", desc: "Note attribuée (1-5)" },
    { name: "message_preview", desc: "Extrait du commentaire" },
  ],
  ticket_user_reply: [
    { name: "username", desc: "Pseudo de l'utilisateur" },
    { name: "ticket_id", desc: "ID du ticket" },
    { name: "order_id", desc: "ID de la commande liée" },
    { name: "message_preview", desc: "Extrait du message reçu" },
  ],
  user_registered: [{ name: "username", desc: "Pseudo du nouvel inscrit" }],
  gift_redeemed: [
    { name: "username", desc: "Pseudo de l'utilisateur" },
    { name: "product", desc: "Cadeau échangé" },
    { name: "variant", desc: "Déclinaison choisie" },
    { name: "points", desc: "Points dépensés" },
  ],
  // --- Utilisateur ---
  order_status_changed: [
    { name: "order_id_short", desc: "ID court de la commande" },
    { name: "new_status", desc: "Nouveau statut (Payée, Livrée…)" },
  ],
  wallet_credited: [
    { name: "amount", desc: "Montant crédité en €" },
    { name: "new_balance", desc: "Nouveau solde du wallet en €" },
  ],
  ticket_admin_reply: [{ name: "ticket_id", desc: "ID court du ticket" }],
};

const AdminTelegramNotifications = ({ onBack }: { onBack: () => void }) => {
  const [adminItems, setAdminItems] = useState<NotificationItem[]>([]);
  const [userItems, setUserItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [link, setLink] = useState<LinkStatus | null>(null);
  const [activeTab, setActiveTab] = useState("admin");
  const sessionToken = localStorage.getItem("plugs_market_token");

  const load = async () => {
    setLoading(true);
    try {
      const [adminRes, userRes, linkRes] = await Promise.all([
        supabase.functions.invoke("admin-telegram", {
          body: { action: "list_admin_notifications", session_token: sessionToken },
        }),
        supabase.functions.invoke("admin-telegram", {
          body: { action: "list_user_notifications", session_token: sessionToken },
        }),
        supabase.functions.invoke("admin-telegram", {
          body: { action: "get_admin_link_status", session_token: sessionToken },
        }),
      ]);
      const norm = (arr: any[]): NotificationItem[] =>
        arr.map((n) => ({
          ...n,
          buttons: Array.isArray(n.buttons)
            ? n.buttons.map((b: any, i: number) => ({
                text: b.text || "",
                url: b.url || "",
                type: b.type === "link" ? "link" : "miniapp",
                row: Number.isFinite(Number(b.row)) ? Number(b.row) : i,
              }))
            : [],
          default_buttons: Array.isArray(n.default_buttons) ? n.default_buttons : [],
        }));
      if (adminRes.data?.notifications) setAdminItems(norm(adminRes.data.notifications));
      if (userRes.data?.notifications) setUserItems(norm(userRes.data.notifications));
      if (linkRes.data?.success) setLink(linkRes.data);
    } catch {
      toast.error("Erreur de chargement");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const updateAdminLocal = (id: string, patch: Partial<NotificationItem>) => {
    setAdminItems((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  };

  const updateUserLocal = (id: string, patch: Partial<NotificationItem>) => {
    setUserItems((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  };

  const save = async (n: NotificationItem, type: "admin" | "user") => {
    setSavingId(n.id);
    try {
      const action = type === "admin" ? "update_admin_notification" : "update_user_notification";
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action, session_token: sessionToken, id: n.id, message_template: n.message_template, is_enabled: n.is_enabled, buttons: n.buttons || [] },
      });
      if (error || data?.error) {
        toast.error(data?.error || "Erreur sauvegarde");
        return;
      }
      toast.success("Notification sauvegardée");
    } finally {
      setSavingId(null);
    }
  };

  const sendTest = async (n: NotificationItem, type: "admin" | "user") => {
    setTestingId(n.id);
    try {
      const action = type === "admin" ? "test_admin_notification" : "test_user_notification";
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action, session_token: sessionToken, id: n.id },
      });
      if (error || data?.error) {
        toast.error(data?.error || "Échec du test");
        return;
      }
      toast.success("Message test envoyé sur Telegram ✅");
    } finally {
      setTestingId(null);
    }
  };

  const renderCard = (n: NotificationItem, type: "admin" | "user") => {
    const variables = EVENT_VARIABLES[n.event_key] || [];
    const updateFn = type === "admin" ? updateAdminLocal : updateUserLocal;

    return (
      <Card key={n.id} className="bg-card card-neon-border">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <CardTitle className="text-base">{n.label}</CardTitle>
              <CardDescription className="text-xs mt-1">{n.description}</CardDescription>
            </div>
            <Switch
              checked={n.is_enabled}
              onCheckedChange={(v) => updateFn(n.id, { is_enabled: v })}
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">Modèle du message</Label>
              <div className="flex items-center gap-1.5">
                {n.default_template && (n.default_template !== n.message_template || JSON.stringify(n.buttons || []) !== JSON.stringify(n.default_buttons || [])) && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 text-[11px] px-2"
                    onClick={() => {
                      updateFn(n.id, {
                        message_template: n.default_template as string,
                        buttons: (n.default_buttons || []).map((b, i) => ({ ...b, row: Number.isFinite(Number(b.row)) ? Number(b.row) : i })),
                      });
                      toast.info("Modèle par défaut restauré — pensez à enregistrer");
                    }}
                  >
                    <RotateCcw size={12} />
                    Réinitialiser
                  </Button>
                )}
                {variables.length > 0 && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" size="sm" className="h-7 gap-1 text-[11px] px-2">
                        <Braces size={12} />
                        Variables
                        <ChevronDown size={12} />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-72 p-1.5">
                      <p className="text-[10px] text-muted-foreground px-2 py-1">
                        Cliquez pour insérer dans le message
                      </p>
                      <div className="max-h-64 overflow-y-auto">
                        {variables.map((v) => (
                          <button
                            key={v.name}
                            type="button"
                            onClick={() =>
                              updateFn(n.id, { message_template: `${n.message_template}{${v.name}}` })
                            }
                            className="w-full text-left px-2 py-1.5 rounded-md hover:bg-muted transition-colors"
                          >
                            <span className="font-mono text-xs text-primary">{`{${v.name}}`}</span>
                            <span className="block text-[10px] text-muted-foreground">{v.desc}</span>
                          </button>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                )}
              </div>
            </div>

            <Textarea
              value={n.message_template}
              onChange={(e) => updateFn(n.id, { message_template: e.target.value })}
              className="text-xs min-h-[120px] font-mono"
            />
          </div>

          <div className="space-y-2 pt-1 border-t border-border/50">
            <div className="flex items-center justify-between gap-2 pt-2">
              <Label className="text-xs">Boutons sous la notification</Label>
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1 text-[11px] px-2"
                onClick={() => {
                  const list = n.buttons || [];
                  if (list.length >= 6) { toast.error("Maximum 6 boutons"); return; }
                  updateFn(n.id, { buttons: [...list, { text: "", url: "/?tab=contact", type: "miniapp", row: list.length }] });
                }}
              >
                <Plus size={12} />
                Ajouter
              </Button>
            </div>
            {(n.buttons || []).length === 0 && (
              <p className="text-[10px] text-muted-foreground">Aucun bouton. La notification sera envoyée sans clavier.</p>
            )}
            {(n.buttons || []).map((b, idx) => {
              const list = n.buttons || [];
              const setBtn = (patch: Partial<NotifButton>) =>
                updateFn(n.id, { buttons: list.map((x, i) => (i === idx ? { ...x, ...patch } : x)) });
              const move = (dir: -1 | 1) => {
                const t = idx + dir;
                if (t < 0 || t >= list.length) return;
                const copy = [...list];
                [copy[idx], copy[t]] = [copy[t], copy[idx]];
                updateFn(n.id, { buttons: copy.map((x, i) => ({ ...x, row: i })) });
              };
              return (
                <div key={idx} className="rounded-lg border border-border/60 bg-muted/30 p-2 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={b.text}
                      onChange={(e) => setBtn({ text: e.target.value })}
                      placeholder="Texte du bouton"
                      className="h-8 text-xs flex-1"
                    />
                    <Button variant="ghost" size="icon" className="h-8 w-8" disabled={idx === 0} onClick={() => move(-1)}>
                      <ChevronUp size={14} />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" disabled={idx === list.length - 1} onClick={() => move(1)}>
                      <ChevronDown size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive"
                      onClick={() => updateFn(n.id, { buttons: list.filter((_, i) => i !== idx).map((x, i) => ({ ...x, row: i })) })}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Select value={b.type} onValueChange={(v) => setBtn({ type: v as NotifButton["type"] })}>
                      <SelectTrigger className="h-8 text-xs w-[110px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="miniapp">Mini App</SelectItem>
                        <SelectItem value="link">Lien</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      value={b.url}
                      onChange={(e) => setBtn({ url: e.target.value })}
                      placeholder={b.type === "link" ? "https://..." : "/?tab=contact"}
                      className="h-8 text-xs flex-1 font-mono"
                    />
                  </div>
                  {b.type === "miniapp" && (
                    <p className="text-[10px] text-muted-foreground">
                      Slug relatif (ex: <span className="font-mono">/?admin=orders&order={"{order_id}"}</span>) — le domaine du site est ajouté automatiquement. Les variables du message sont utilisables.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() => save(n, type)}
              disabled={savingId === n.id}
              className="flex-1"
              size="sm"
            >
              {savingId === n.id ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />}
              Sauvegarder
            </Button>
            <Button
              onClick={() => sendTest(n, type)}
              disabled={testingId === n.id || !link?.linked}
              variant="outline"
              size="sm"
            >
              {testingId === n.id ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
              Test
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  };

  const renderList = (items: NotificationItem[], type: "admin" | "user") => {
    if (loading) {
      return (
        <Card className="bg-card card-neon-border">
          <CardContent className="py-8 text-center text-muted-foreground">
            <RefreshCw size={20} className="animate-spin mx-auto mb-2" />
            Chargement...
          </CardContent>
        </Card>
      );
    }
    if (items.length === 0) {
      return (
        <Card className="bg-card card-neon-border">
          <CardContent className="py-8 text-center text-muted-foreground text-sm">
            Aucune notification configurée
          </CardContent>
        </Card>
      );
    }
    return <div className="space-y-4">{items.map((n) => renderCard(n, type))}</div>;
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Bell className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Notifications Bot</h2>
      </div>

      {/* Status admin link */}
      {link && (
        <Card className={`bg-card card-neon-border mb-4 ${link.linked ? "" : "border-destructive/40"}`}>
          <CardContent className="py-3 flex items-start gap-3">
            {link.linked ? (
              <CheckCircle2 className="text-primary shrink-0 mt-0.5" size={18} />
            ) : (
              <AlertTriangle className="text-destructive shrink-0 mt-0.5" size={18} />
            )}
            <div className="text-xs space-y-1">
              {link.linked ? (
                <p>
                  Compte admin <b>{link.admin_username}</b> lié au bot Telegram. Les notifications seront envoyées en privé.
                </p>
              ) : (
                <>
                  <p className="font-semibold text-destructive">Aucun admin lié au bot.</p>
                  <p className="text-muted-foreground">
                    Ouvrez {link.bot_username ? <span className="font-mono">@{link.bot_username}</span> : "votre bot"} sur Telegram et envoyez <span className="font-mono">/start</span> depuis le compte admin pour activer les notifications.
                  </p>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="w-full mb-4">
          <TabsTrigger value="admin" className="flex-1 gap-1.5">
            <Shield size={14} />
            Admin
          </TabsTrigger>
          <TabsTrigger value="user" className="flex-1 gap-1.5">
            <Users size={14} />
            Utilisateurs
          </TabsTrigger>
        </TabsList>

        <TabsContent value="admin">
          <p className="text-xs text-muted-foreground mb-3">
            Notifications envoyées à l'administrateur (vous) sur Telegram.
          </p>
          {renderList(adminItems, "admin")}
        </TabsContent>

        <TabsContent value="user">
          <p className="text-xs text-muted-foreground mb-3">
            Notifications envoyées aux utilisateurs qui ont lié leur compte Telegram.
          </p>
          {renderList(userItems, "user")}
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default AdminTelegramNotifications;
