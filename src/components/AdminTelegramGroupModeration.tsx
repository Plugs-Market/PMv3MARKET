import { useEffect, useRef, useState } from "react";
import { Filter, LinkIcon, Sparkles, Trash2, Plus, X, Broom } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { telegramInvoke } from "@/lib/telegram-admin/telegram-admin-client";

export interface GroupWelcomeButton {
  id: string;
  text: string;
  url: string;
  type: "url" | "web_app";
  row: number;
}

export interface GroupModerationSettings {
  word_filter: { enabled: boolean; words: string[] };
  link_filter: { enabled: boolean; allowed: string[] };
  service_cleanup: { enabled: boolean };
  group_welcome: {
    enabled: boolean;
    text: string;
    delete_previous: boolean;
    buttons: GroupWelcomeButton[];
  };
}

export const EMPTY_GROUP_MODERATION: GroupModerationSettings = {
  word_filter: { enabled: false, words: [] },
  link_filter: { enabled: false, allowed: [] },
  service_cleanup: { enabled: false },
  group_welcome: { enabled: false, text: "Bienvenue {first_name} ! 👋", delete_previous: false, buttons: [] },
};

interface Props {
  chatId: number;
  initial: GroupModerationSettings;
}

const newId = () => `gwb_${Math.random().toString(36).slice(2, 10)}`;

const AdminTelegramGroupModeration = ({ chatId, initial }: Props) => {
  const [settings, setSettings] = useState<GroupModerationSettings>(initial);
  const [newWord, setNewWord] = useState("");
  const [newLink, setNewLink] = useState("");
  const [saving, setSaving] = useState(false);
  const sessionToken = localStorage.getItem("plugs_market_token");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyRef = useRef(false);

  useEffect(() => {
    setSettings(initial);
    readyRef.current = false;
    const t = setTimeout(() => { readyRef.current = true; }, 0);
    return () => clearTimeout(t);
  }, [initial]);

  useEffect(() => {
    if (!readyRef.current) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      setSaving(true);
      try {
        const { data, error } = await telegramInvoke({
          body: { action: "set_group_moderation", session_token: sessionToken, chat_id: chatId, settings },
        });
        if (error || !data?.success) {
          toast.error(data?.error || "Enregistrement impossible");
          return;
        }
      } catch {
        toast.error("Erreur de connexion");
      } finally {
        setSaving(false);
      }
    }, 600);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [settings, chatId, sessionToken]);

  const patch = (p: Partial<GroupModerationSettings>) => setSettings((s) => ({ ...s, ...p }));

  const addWord = () => {
    const v = newWord.trim().toLowerCase();
    if (!v) return;
    if (settings.word_filter.words.includes(v)) { toast.error("Déjà dans la liste"); return; }
    if (settings.word_filter.words.length >= 100) { toast.error("Limite : 100 mots"); return; }
    patch({ word_filter: { ...settings.word_filter, words: [...settings.word_filter.words, v] } });
    setNewWord("");
  };

  const addLink = () => {
    const v = newLink.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
    if (!v) return;
    if (settings.link_filter.allowed.includes(v)) { toast.error("Déjà dans la liste"); return; }
    if (settings.link_filter.allowed.length >= 50) { toast.error("Limite : 50 entrées"); return; }
    patch({ link_filter: { ...settings.link_filter, allowed: [...settings.link_filter.allowed, v] } });
    setNewLink("");
  };

  const updateButton = (id: string, p: Partial<GroupWelcomeButton>) =>
    patch({
      group_welcome: {
        ...settings.group_welcome,
        buttons: settings.group_welcome.buttons.map((b) => (b.id === id ? { ...b, ...p } : b)),
      },
    });

  const gw = settings.group_welcome;

  return (
    <>
      {/* Filtre de mots */}
      <Card className="bg-card card-neon-border mt-4">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <Filter size={18} className="text-primary mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Filtre de mots</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Supprime automatiquement les messages contenant un mot interdit. Les administrateurs sont exemptés.
                </p>
              </div>
            </div>
            <Switch
              checked={settings.word_filter.enabled}
              onCheckedChange={(v) => patch({ word_filter: { ...settings.word_filter, enabled: v } })}
            />
          </div>
          <div className="flex gap-2">
            <Input
              value={newWord}
              onChange={(e) => setNewWord(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addWord(); } }}
              placeholder="Mot ou expression"
              className="text-sm"
            />
            <Button size="sm" onClick={addWord} className="shrink-0"><Plus size={14} /></Button>
          </div>
          <p className="text-[11px] text-muted-foreground">{settings.word_filter.words.length}/100</p>
          {settings.word_filter.words.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {settings.word_filter.words.map((w) => (
                <span key={w} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-background/60 border border-border/40 text-xs">
                  {w}
                  <button
                    onClick={() => patch({ word_filter: { ...settings.word_filter, words: settings.word_filter.words.filter((x) => x !== w) } })}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Filtre de liens */}
      <Card className="bg-card card-neon-border mt-4">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <LinkIcon size={18} className="text-primary mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Filtre de liens</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Seuls les liens de la liste blanche sont autorisés, tous les autres messages sont supprimés.
                </p>
              </div>
            </div>
            <Switch
              checked={settings.link_filter.enabled}
              onCheckedChange={(v) => patch({ link_filter: { ...settings.link_filter, enabled: v } })}
            />
          </div>
          <div className="flex gap-2">
            <Input
              value={newLink}
              onChange={(e) => setNewLink(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } }}
              placeholder="exemple.com ou t.me/monsalon"
              className="text-sm"
            />
            <Button size="sm" onClick={addLink} className="shrink-0"><Plus size={14} /></Button>
          </div>
          <p className="text-[11px] text-muted-foreground">{settings.link_filter.allowed.length}/50</p>
          {settings.link_filter.allowed.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {settings.link_filter.allowed.map((l) => (
                <span key={l} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-background/60 border border-border/40 text-xs font-mono">
                  {l}
                  <button
                    onClick={() => patch({ link_filter: { ...settings.link_filter, allowed: settings.link_filter.allowed.filter((x) => x !== l) } })}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Nettoyage des messages de service */}
      <Card className="bg-card card-neon-border mt-4">
        <CardContent className="p-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <Trash2 size={18} className="text-primary mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Nettoyage des messages de service</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Supprime les « X a rejoint le groupe », « X a quitté », changement de photo ou de titre, message épinglé…
              </p>
            </div>
          </div>
          <Switch
            checked={settings.service_cleanup.enabled}
            onCheckedChange={(v) => patch({ service_cleanup: { enabled: v } })}
          />
        </CardContent>
      </Card>

      {/* Message de bienvenue du groupe */}
      <Card className="bg-card card-neon-border mt-4">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <Sparkles size={18} className="text-primary mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Message de bienvenue du groupe</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Envoyé dans le chat à l'arrivée d'un nouveau membre. Variables : {"{first_name}"}, {"{username}"}, {"{title}"}.
                </p>
              </div>
            </div>
            <Switch
              checked={gw.enabled}
              onCheckedChange={(v) => patch({ group_welcome: { ...gw, enabled: v } })}
            />
          </div>

          <Textarea
            value={gw.text}
            onChange={(e) => patch({ group_welcome: { ...gw, text: e.target.value.slice(0, 1024) } })}
            rows={3}
            className="text-sm"
            placeholder="Bienvenue {first_name} ! 👋"
          />

          <div className="flex items-center justify-between gap-3 p-2 rounded-xl bg-background/50 border border-border/30">
            <span className="text-xs text-muted-foreground">Supprimer le message de bienvenue précédent</span>
            <Switch
              checked={gw.delete_previous}
              onCheckedChange={(v) => patch({ group_welcome: { ...gw, delete_previous: v } })}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Boutons ({gw.buttons.length}/10)</p>
              <Button
                size="sm"
                variant="outline"
                disabled={gw.buttons.length >= 10}
                onClick={() =>
                  patch({
                    group_welcome: {
                      ...gw,
                      buttons: [...gw.buttons, { id: newId(), text: "Bouton", url: "", type: "url", row: gw.buttons.length }],
                    },
                  })
                }
              >
                <Plus size={14} /> Ajouter
              </Button>
            </div>
            {gw.buttons.map((b) => (
              <div key={b.id} className="p-2.5 rounded-xl bg-background/50 border border-border/30 space-y-2">
                <div className="flex gap-2">
                  <Input
                    value={b.text}
                    onChange={(e) => updateButton(b.id, { text: e.target.value.slice(0, 64) })}
                    placeholder="Texte du bouton"
                    className="text-sm"
                  />
                  <button
                    onClick={() => patch({ group_welcome: { ...gw, buttons: gw.buttons.filter((x) => x.id !== b.id) } })}
                    className="text-muted-foreground hover:text-destructive shrink-0 p-1"
                    title="Supprimer"
                  >
                    <X size={16} />
                  </button>
                </div>
                <Input
                  value={b.url}
                  onChange={(e) => updateButton(b.id, { url: e.target.value.slice(0, 500) })}
                  placeholder="https://... ou /rocket"
                  className="text-sm font-mono"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Select value={b.type} onValueChange={(v) => updateButton(b.id, { type: v as "url" | "web_app" })}>
                    <SelectTrigger className="text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="url">Lien externe</SelectItem>
                      <SelectItem value="web_app">Mini App</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    min={0}
                    value={b.row}
                    onChange={(e) => updateButton(b.id, { row: Math.max(0, Number(e.target.value) || 0) })}
                    className="text-xs"
                    placeholder="Ligne"
                  />
                </div>
              </div>
            ))}
            {gw.buttons.length === 0 && (
              <p className="text-[11px] text-muted-foreground italic">Aucun bouton.</p>
            )}
          </div>

          <p className="text-[10px] text-muted-foreground/70 italic">
            {saving ? "Enregistrement..." : "Les réglages sont enregistrés automatiquement pour ce groupe."}
          </p>
        </CardContent>
      </Card>
    </>
  );
};

export default AdminTelegramGroupModeration;
