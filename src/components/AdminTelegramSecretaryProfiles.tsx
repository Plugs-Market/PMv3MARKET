import { useEffect, useState } from "react";
import { ArrowLeft, Plus, Loader2, Bot, Trash2, Check, RefreshCw, Link2, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { telegramInvoke } from "@/lib/telegram-admin/telegram-admin-client";

export interface SecretaryProfile {
  id: string;
  telegram_id: number | null;
  username: string | null;
  display_name: string;
  code: string;
  is_active: boolean;
  is_default: boolean;
  auto_reply: string | null;
  notes: string | null;
  bot_username: string | null;
  bot_name: string | null;
  bot_webhook_ok: boolean;
}

const empty = {
  id: undefined as string | undefined,
  display_name: "",
  username: "",
  telegram_id: "",
  auto_reply: "",
  notes: "",
  is_active: true,
  is_default: false,
};

const AdminTelegramSecretaryProfiles = ({ onBack }: { onBack: () => void }) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<SecretaryProfile[]>([]);
  const [form, setForm] = useState<typeof empty>(empty);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [botTarget, setBotTarget] = useState<SecretaryProfile | null>(null);
  const [botToken, setBotToken] = useState("");
  const [linking, setLinking] = useState(false);

  const call = async (action: string, extra: Record<string, unknown> = {}) => {
    const { data, error } = await telegramInvoke({
      body: { action, session_token: sessionToken, ...extra },
    });
    if (error) throw new Error(error.message);
    if ((data as any)?.error) throw new Error((data as any).error);
    return data as any;
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await call("support_profile_list");
      setProfiles(data.profiles || []);
    } catch (e: any) {
      toast.error(e.message || "Chargement impossible");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const save = async () => {
    if (!form.display_name.trim()) { toast.error("Nom du profil requis"); return; }
    setSaving(true);
    try {
      await call("support_profile_save", { profile: form });
      toast.success("Profil enregistré");
      setEditOpen(false);
      setForm(empty);
      await load();
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };

  const remove = async (p: SecretaryProfile) => {
    try {
      await call("support_profile_delete", { profile_id: p.id });
      toast.success("Profil supprimé");
      await load();
    } catch (e: any) { toast.error(e.message); }
  };

  const linkBot = async () => {
    if (!botTarget || !botToken.trim()) return;
    setLinking(true);
    try {
      const res = await call("support_profile_set_bot", { profile_id: botTarget.id, bot_token: botToken.trim() });
      toast.success(`Compte @${res.bot?.username} relié${res.webhook_ok ? "" : " (webhook en erreur)"}`);
      if (!res.webhook_ok && res.webhook_error) toast.error(res.webhook_error);
      setBotTarget(null);
      setBotToken("");
      await load();
    } catch (e: any) { toast.error(e.message); } finally { setLinking(false); }
  };

  const unlinkBot = async (p: SecretaryProfile) => {
    try {
      await call("support_profile_clear_bot", { profile_id: p.id });
      toast.success("Compte délié");
      await load();
    } catch (e: any) { toast.error(e.message); }
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0"><ArrowLeft size={20} /></Button>
        <Bot className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text flex-1">Profils secrétariat</h2>
        <Button variant="ghost" size="icon" onClick={load} disabled={loading}>
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
        </Button>
      </div>

      <p className="text-xs text-muted-foreground mb-4">
        Chaque profil peut être relié à son propre compte Telegram (bot). Les réponses envoyées
        depuis l'application partent alors de ce compte, et non du bot support global.
      </p>

      <Button className="w-full rounded-xl mb-4" size="lg" onClick={() => { setForm(empty); setEditOpen(true); }}>
        <Plus size={16} className="mr-2" /> Nouveau profil
      </Button>

      {loading && <div className="flex justify-center py-10"><Loader2 className="animate-spin text-primary" /></div>}
      {!loading && profiles.length === 0 && (
        <Card className="bg-card card-neon-border"><CardContent className="p-6 text-center text-sm text-muted-foreground">
          Aucun profil secrétariat pour l'instant.
        </CardContent></Card>
      )}

      <div className="space-y-2.5">
        {profiles.map((p) => (
          <Card key={p.id} className="bg-card card-neon-border">
            <CardContent className="p-3 space-y-2">
              <div className="flex items-center gap-2">
                <p className="font-semibold flex-1 truncate">{p.display_name}</p>
                {p.is_default && <Badge className="text-[10px]">Défaut</Badge>}
                <Badge variant={p.is_active ? "default" : "secondary"} className="text-[10px]">
                  {p.is_active ? "Actif" : "Inactif"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {p.username ? `@${p.username}` : "Aucun pseudo"} · code <span className="font-mono">{p.code}</span>
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {p.bot_username ? (
                  <>
                    <Badge variant="outline" className="text-emerald-400">Compte @{p.bot_username}</Badge>
                    <Badge variant="outline" className={p.bot_webhook_ok ? "text-emerald-400" : "text-amber-400"}>
                      {p.bot_webhook_ok ? "Webhook OK" : "Webhook KO"}
                    </Badge>
                  </>
                ) : (
                  <Badge variant="outline" className="text-amber-400">Aucun compte relié</Badge>
                )}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" className="rounded-xl" onClick={() => {
                  setForm({
                    id: p.id, display_name: p.display_name, username: p.username || "",
                    telegram_id: p.telegram_id ? String(p.telegram_id) : "",
                    auto_reply: p.auto_reply || "", notes: p.notes || "",
                    is_active: p.is_active, is_default: p.is_default,
                  });
                  setEditOpen(true);
                }}>Modifier</Button>
                {p.bot_username ? (
                  <Button size="sm" variant="outline" className="rounded-xl" onClick={() => unlinkBot(p)}>
                    <Unlink size={14} className="mr-1.5" /> Délier
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" className="rounded-xl" onClick={() => { setBotTarget(p); setBotToken(""); }}>
                    <Link2 size={14} className="mr-1.5" /> Relier un compte
                  </Button>
                )}
                <Button size="sm" variant="destructive" className="rounded-xl" onClick={() => remove(p)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="rounded-2xl max-w-sm max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{form.id ? "Modifier le profil" : "Nouveau profil"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Nom affiché</Label>
              <Input className="rounded-xl" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} placeholder="Secrétariat Léa" />
            </div>
            <div className="space-y-1.5">
              <Label>Pseudo Telegram</Label>
              <Input className="rounded-xl" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="@lea_support" />
            </div>
            <div className="space-y-1.5">
              <Label>ID Telegram (optionnel)</Label>
              <Input className="rounded-xl" inputMode="numeric" value={form.telegram_id} onChange={(e) => setForm({ ...form, telegram_id: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Réponse automatique</Label>
              <Textarea className="rounded-xl" rows={3} value={form.auto_reply} onChange={(e) => setForm({ ...form, auto_reply: e.target.value })} placeholder="Bonjour, votre message a bien été reçu…" />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border p-3">
              <span className="text-sm">Profil actif</span>
              <Switch checked={form.is_active} onCheckedChange={(v) => setForm({ ...form, is_active: v })} />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border p-3">
              <span className="text-sm">Profil par défaut</span>
              <Switch checked={form.is_default} onCheckedChange={(v) => setForm({ ...form, is_default: v })} />
            </div>
            <Button className="w-full rounded-xl" onClick={save} disabled={saving}>
              {saving ? <Loader2 size={16} className="animate-spin mr-2" /> : <Check size={16} className="mr-2" />} Enregistrer
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!botTarget} onOpenChange={(v) => !v && setBotTarget(null)}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader><DialogTitle>Relier un compte Telegram</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Collez le token du bot appartenant à « {botTarget?.display_name} ». Les messages reçus par ce
              compte arriveront ici, et vos réponses partiront de ce même compte.
            </p>
            <Input
              className="rounded-xl font-mono text-xs"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder="123456789:AA..."
              autoComplete="off"
            />
            <Button className="w-full rounded-xl" onClick={linkBot} disabled={linking || !botToken.trim()}>
              {linking ? <Loader2 size={16} className="animate-spin mr-2" /> : <Link2 size={16} className="mr-2" />} Relier
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminTelegramSecretaryProfiles;
