import { useState, useRef, useEffect } from "react";
import { ArrowLeft, Megaphone, ImagePlus, X, Plus, Trash2, Send, RefreshCw, Link2, AppWindow, Save, FileText, Bot, ArrowUp, ArrowDown, Rows3, History, CheckCircle2, XCircle, Loader2, Hash, Image as ImageIcon, FolderOpen, Video } from "lucide-react";
import MediaLibraryPicker, { MediaLibraryItem } from "@/components/MediaLibraryPicker";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface AnnounceButton {
  text: string;
  url: string;
  type: "url" | "web_app";
  row: number;
}

interface SavedTemplate {
  name: string;
  message: string;
  buttons: AnnounceButton[];
  savedAt: string;
}

interface AdminTelegramAnnounceProps {
  onBack: () => void;
}

const MAX_BUTTONS = 6;

const AdminTelegramAnnounce = ({ onBack }: AdminTelegramAnnounceProps) => {
  const [message, setMessage] = useState("");
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [mediaPreviews, setMediaPreviews] = useState<{ url: string; type: "image" | "video" }[]>([]);
  const [libraryMedia, setLibraryMedia] = useState<MediaLibraryItem[]>([]);
  const [libraryPickerOpen, setLibraryPickerOpen] = useState(false);
  const [buttons, setButtons] = useState<AnnounceButton[]>([]);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ sent: number; failed: number } | null>(null);
  const [progress, setProgress] = useState<{ jobId: string; total: number; sent: number; failed: number; status: string } | null>(null);
  const pollRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ACTIVE_JOB_KEY = "plugs_market_broadcast_job_id";

  const pollJob = (jobId: string) => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    const tick = async () => {
      try {
        const token = localStorage.getItem("plugs_market_token");
        const { data } = await supabase.functions.invoke("admin-telegram", {
          body: { action: "broadcast_status", session_token: token, job_id: jobId },
        });
        const job = data?.job;
        if (!job) return;
        setProgress({ jobId, total: job.total, sent: job.sent, failed: job.failed, status: job.status });
        if (job.status === "completed" || job.status === "failed") {
          if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
          setSending(false);
          setResult({ sent: job.sent, failed: job.failed });
          localStorage.removeItem(ACTIVE_JOB_KEY);
          if (job.status === "completed") {
            toast.success(`Annonce envoyée à ${job.sent}/${job.total} utilisateurs`);
          } else {
            toast.error(`Envoi interrompu : ${job.error || "erreur inconnue"}`);
          }
        }
      } catch {
        /* keep polling */
      }
    };
    tick();
    pollRef.current = window.setInterval(tick, 3000);
  };

  // Reprend le suivi d'un envoi en cours si l'utilisateur a fermé/rouvert l'onglet
  useEffect(() => {
    const existing = localStorage.getItem(ACTIVE_JOB_KEY);
    if (existing) {
      setSending(true);
      pollJob(existing);
    }
    return () => { if (pollRef.current) window.clearInterval(pollRef.current); };
  }, []);

  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);

  const [activeTab, setActiveTab] = useState<"compose" | "drafts" | "history">("compose");

  // Historique des annonces envoyées
  interface BroadcastJob {
    id: string;
    bot_target: string;
    total: number;
    sent: number;
    failed: number;
    status: string;
    error: string | null;
    message_text: string | null;
    buttons: any[] | null;
    media_count: number;
    created_at: string;
    finished_at: string | null;
  }
  const [history, setHistory] = useState<BroadcastJob[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);
  const [historySchemaMissing, setHistorySchemaMissing] = useState(false);

  const fetchHistory = async () => {
    setLoadingHistory(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "list_broadcast_jobs", session_token: token, limit: 100 },
      });
      if (error || data?.error) {
        toast.error(data?.error || "Erreur de chargement de l'historique");
        return;
      }
      setHistory(data?.jobs || []);
      setHistorySchemaMissing(!!data?.schema_missing);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoadingHistory(false);
    }
  };


  const handleDeleteHistory = async (jobId: string) => {
    if (!confirm("Supprimer cette annonce de l'historique ?")) return;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "delete_broadcast_job", session_token: token, job_id: jobId },
      });
      if (error || data?.error) {
        toast.error(data?.error || "Erreur de suppression");
        return;
      }
      setHistory((prev) => prev.filter((j) => j.id !== jobId));
      toast.success("Annonce retirée de l'historique");
    } catch {
      toast.error("Erreur de connexion");
    }
  };

  const handleReuseHistory = (job: BroadcastJob) => {
    setMessage(job.message_text || "");
    const btns = Array.isArray(job.buttons) ? job.buttons : [];
    setButtons(btns.map((b: any, i: number) => ({
      text: b.text || "",
      url: b.url || "",
      type: (b.type === "web_app" ? "web_app" : "url") as "url" | "web_app",
      row: typeof b.row === "number" ? b.row : i,
    })));
    setActiveTab("compose");
    toast.success("Contenu chargé dans le composeur");
  };

  const formatJobDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };




  const [mainBotAvailable, setMainBotAvailable] = useState(false);
  const [backupBotAvailable, setBackupBotAvailable] = useState(false);
  const [botTarget, setBotTarget] = useState<"main" | "backup">("main");

  const fetchBots = async () => {
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "get_config", session_token: token },
      });
      const cfg = data?.config;
      const main = !!cfg?.bot_token_masked;
      const backup = !!cfg?.backup_bot_token_masked && !!cfg?.backup_bot_enabled;
      setMainBotAvailable(main);
      setBackupBotAvailable(backup);
      if (!main && backup) setBotTarget("backup");
    } catch {}
  };

  const fetchTemplates = async () => {
    setLoadingTemplates(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "list_announce_templates", session_token: token },
      });
      if (error || data?.error) {
        toast.error(data?.error || "Erreur de chargement des modèles");
        return;
      }
      setTemplates(data?.templates || []);
    } catch {
      toast.error("Erreur de connexion");
    } finally {
      setLoadingTemplates(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
    fetchBots();
  }, []);

  const handleSaveTemplate = async () => {
    const name = templateName.trim();
    if (!name) { toast.error("Donnez un nom au modèle"); return; }
    if (!message.trim()) { toast.error("Le message est vide"); return; }

    setSavingTemplate(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: {
          action: "save_announce_template",
          session_token: token,
          name,
          message: message.trim(),
          buttons: buttons.filter(b => b.text.trim() && b.url.trim()),
        },
      });
      if (error || data?.error) {
        toast.error(data?.error || "Erreur sauvegarde");
        return;
      }
      setTemplateName("");
      toast.success(`Modèle "${name}" sauvegardé`);
      await fetchTemplates();
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleLoadTemplate = (t: SavedTemplate) => {
    setMessage(t.message);
    // Backward-compat: anciens modèles sans `row` -> chaque bouton sur sa propre ligne
    setButtons((t.buttons || []).map((b, i) => ({ ...b, row: typeof b.row === "number" ? b.row : i })));
    setActiveTab("compose");
    toast.success(`Modèle "${t.name}" chargé`);
  };

  const handleDeleteTemplate = async (name: string) => {
    if (!confirm(`Supprimer le modèle "${name}" ?`)) return;
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: { action: "delete_announce_template", session_token: token, name },
      });
      if (error || data?.error) {
        toast.error(data?.error || "Erreur suppression");
        return;
      }
      toast.success("Modèle supprimé");
      await fetchTemplates();
    } catch {
      toast.error("Erreur de connexion");
    }
  };

  const MAX_MEDIA = 9;
  const MAX_FILE_SIZE = 1000 * 1024 * 1024; // 1000 Mo (vidéos comprises)

  const handleMediaSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const remaining = MAX_MEDIA - mediaFiles.length - libraryMedia.length;
    if (remaining <= 0) {
      toast.error(`Maximum ${MAX_MEDIA} médias`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const accepted: File[] = [];
    const previews: { url: string; type: "image" | "video" }[] = [];
    for (const file of files.slice(0, remaining)) {
      if (file.size > MAX_FILE_SIZE) {
        toast.error(`"${file.name}" dépasse 50 Mo`);
        continue;
      }
      const isVideo = file.type.startsWith("video/");
      const isImage = file.type.startsWith("image/");
      if (!isVideo && !isImage) {
        toast.error(`"${file.name}" n'est ni une image ni une vidéo`);
        continue;
      }
      accepted.push(file);
      previews.push({ url: URL.createObjectURL(file), type: isVideo ? "video" : "image" });
    }
    if (accepted.length > 0) {
      setMediaFiles((prev) => [...prev, ...accepted]);
      setMediaPreviews((prev) => [...prev, ...previews]);
    }
    if (files.length > remaining) {
      toast.warning(`Seuls les ${remaining} premiers fichiers ont été ajoutés (max ${MAX_MEDIA})`);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeMedia = (index: number) => {
    setMediaFiles((prev) => prev.filter((_, i) => i !== index));
    setMediaPreviews((prev) => {
      const removed = prev[index];
      if (removed) URL.revokeObjectURL(removed.url);
      return prev.filter((_, i) => i !== index);
    });
  };

  const addButton = () => {
    if (buttons.length >= MAX_BUTTONS) return;
    const nextRow = buttons.length === 0 ? 0 : Math.max(...buttons.map((b) => b.row)) + 1;
    setButtons([...buttons, { text: "", url: "", type: "url", row: nextRow }]);
  };

  const updateButton = (index: number, field: keyof AnnounceButton, value: string | number) => {
    const updated = [...buttons];
    updated[index] = { ...updated[index], [field]: value } as AnnounceButton;
    setButtons(updated);
  };

  const removeButton = (index: number) => {
    setButtons(buttons.filter((_, i) => i !== index));
  };

  const moveButton = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= buttons.length) return;
    const updated = [...buttons];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    setButtons(updated);
  };

  // Lignes disponibles pour un bouton donné : lignes existantes + une nouvelle ligne en plus
  const getRowOptions = (currentIndex: number): number[] => {
    const rowsInUse = Array.from(new Set(buttons.map((b) => b.row))).sort((a, b) => a - b);
    const max = rowsInUse.length > 0 ? Math.max(...rowsInUse) : -1;
    // Renumérotation visuelle plus tard à l'envoi — ici on expose des index 0..max+1
    const opts = new Set<number>(rowsInUse);
    opts.add(max + 1);
    opts.add(buttons[currentIndex].row);
    return Array.from(opts).sort((a, b) => a - b);
  };

  const toggleButtonType = (index: number) => {
    const updated = [...buttons];
    updated[index] = { ...updated[index], type: updated[index].type === "url" ? "web_app" : "url" };
    setButtons(updated);
  };

  const handleSend = async () => {
    if (!message.trim()) {
      toast.error("Écrivez un message avant d'envoyer");
      return;
    }

    const validButtons = buttons.filter(b => b.text.trim() && b.url.trim());

    if (!confirm(`Envoyer cette annonce à tous les utilisateurs Telegram ?`)) return;

    setSending(true);
    setResult(null);
    setProgress(null);

    try {
      const token = localStorage.getItem("plugs_market_token");
      const formData = new FormData();
      formData.append("action", "broadcast");
      formData.append("session_token", token || "");
      formData.append("message_text", message.trim());
      formData.append("buttons", JSON.stringify(validButtons));
      formData.append("bot_target", botTarget);

      for (const f of mediaFiles) {
        formData.append("media_files", f);
      }
      if (libraryMedia.length > 0) {
        formData.append(
          "library_media",
          JSON.stringify(libraryMedia.map((m) => ({ bucket: m.bucket, path: m.path, type: m.type, url: m.url }))),
        );
      }

      const { data, error } = await supabase.functions.invoke("admin-telegram", {
        body: formData,
      });

      if (error || data?.error) {
        toast.error(data?.error || "Erreur lors de l'envoi");
        setSending(false);
        return;
      }

      const jobId = data?.job_id;
      const total = data?.total || 0;
      if (jobId) {
        localStorage.setItem(ACTIVE_JOB_KEY, jobId);
        setProgress({ jobId, total, sent: 0, failed: 0, status: "running" });
        toast.success(`Envoi lancé en arrière-plan vers ${total} utilisateurs — vous pouvez fermer l'onglet.`);
        pollJob(jobId);
      } else {
        // Fallback compat ancienne réponse
        setResult({ sent: data.sent || 0, failed: data.failed || 0 });
        setSending(false);
      }
    } catch {
      toast.error("Erreur de connexion");
      setSending(false);
    }
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={onBack} className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={20} />
        </button>
        <Megaphone className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Message d'Annonces</h2>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          const next = v as "compose" | "drafts" | "history";
          setActiveTab(next);
          if (next === "history") fetchHistory();
        }}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-3 mb-4">
          <TabsTrigger value="compose" className="gap-1.5 text-xs">
            <Megaphone size={14} /> Composer
          </TabsTrigger>
          <TabsTrigger value="drafts" className="gap-1.5 text-xs">
            <FileText size={14} /> Brouillons{templates.length > 0 ? ` (${templates.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5 text-xs">
            <History size={14} /> Historique
          </TabsTrigger>
        </TabsList>

        {/* DRAFTS TAB */}
        <TabsContent value="drafts" className="mt-0 space-y-2">
          <Card className="bg-card card-neon-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <FileText size={16} />
                Brouillons sauvegardés ({templates.length})
              </CardTitle>
              <CardDescription>
                Chargez un brouillon pour le réutiliser dans le composeur.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0 space-y-2">
              {loadingTemplates ? (
                <p className="text-xs text-muted-foreground text-center py-6 flex items-center justify-center gap-2">
                  <RefreshCw size={12} className="animate-spin" /> Chargement…
                </p>
              ) : templates.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6">Aucun brouillon sauvegardé pour le moment.</p>
              ) : (
                templates.map((t) => (
                  <div key={t.name} className="flex items-center gap-2 p-2.5 rounded-lg bg-secondary/50 border border-border">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{t.name}</p>
                      <p className="text-xs text-muted-foreground truncate">{t.message.slice(0, 60)}{t.message.length > 60 ? "…" : ""}</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => handleLoadTemplate(t)} className="shrink-0 text-xs">
                      Charger
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => handleDeleteTemplate(t.name)} className="shrink-0 text-destructive hover:bg-destructive/10">
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* HISTORY TAB */}
        <TabsContent value="history" className="mt-0 space-y-2">
          <Card className="bg-card card-neon-border">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <History size={16} />
                    Historique des envois ({history.length})
                  </CardTitle>
                  <CardDescription>
                    Toutes les annonces envoyées, avec destinataires et résultats.
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={fetchHistory} disabled={loadingHistory} className="gap-1 text-xs shrink-0">
                  <RefreshCw size={12} className={loadingHistory ? "animate-spin" : ""} /> Actualiser
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0 space-y-2">
              {historySchemaMissing && (
                <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-xs text-yellow-200">
                  <p className="font-semibold mb-1">⚠️ Migrations SQL non appliquées</p>
                  <p className="opacity-90">
                    La table <code className="font-mono">telegram_broadcast_jobs</code> n'existe pas encore sur ce projet.
                    L'envoi d'annonces fonctionne, mais l'historique et le suivi de progression sont désactivés.
                    Mets à jour le workflow Sync Remix dans ce dépôt puis relance l'update GitHub : les fichiers SQL sont maintenant inclus dans les PR de mise à jour, avec vérification automatique après merge.
                  </p>
                </div>
              )}
              {loadingHistory ? (
                <p className="text-xs text-muted-foreground text-center py-6 flex items-center justify-center gap-2">
                  <RefreshCw size={12} className="animate-spin" /> Chargement…
                </p>
              ) : history.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6">Aucune annonce envoyée pour le moment.</p>
              ) : (
                history.map((job) => {
                  const isOpen = expandedHistory === job.id;
                  const StatusIcon = job.status === "completed" ? CheckCircle2 : job.status === "running" ? Loader2 : XCircle;
                  const statusColor = job.status === "completed" ? "text-green-400" : job.status === "running" ? "text-primary" : "text-destructive";
                  const successRate = job.total > 0 ? Math.round((job.sent / job.total) * 100) : 0;
                  return (
                    <div key={job.id} className="rounded-lg bg-secondary/50 border border-border overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpandedHistory(isOpen ? null : job.id)}
                        className="w-full text-left p-3 flex items-start gap-2 hover:bg-secondary/70 transition-colors"
                      >
                        <StatusIcon size={16} className={`${statusColor} shrink-0 mt-0.5 ${job.status === "running" ? "animate-spin" : ""}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-medium text-muted-foreground">
                              {formatJobDate(job.created_at)}
                            </p>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 shrink-0">
                              {job.bot_target === "backup" ? "Bot secours" : "Bot principal"}
                            </span>
                          </div>
                          <p className="text-sm mt-1 line-clamp-2 break-words">
                            {(job.message_text || "(sans message)").replace(/<[^>]+>/g, "")}
                          </p>
                          <div className="flex items-center gap-3 mt-1.5 text-[11px] flex-wrap">
                            <span className="text-green-400 font-medium">✓ {job.sent}</span>
                            {job.failed > 0 && <span className="text-destructive font-medium">✗ {job.failed}</span>}
                            <span className="text-muted-foreground">/ {job.total} destinataires</span>
                            {job.media_count > 0 && (
                              <span className="text-muted-foreground flex items-center gap-0.5">
                                <ImageIcon size={10} /> {job.media_count}
                              </span>
                            )}
                            {Array.isArray(job.buttons) && job.buttons.length > 0 && (
                              <span className="text-muted-foreground flex items-center gap-0.5">
                                <Link2 size={10} /> {job.buttons.length}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                      {isOpen && (
                        <div className="px-3 pb-3 pt-1 border-t border-border bg-background/40 space-y-2">
                          <div className="grid grid-cols-2 gap-2 text-[11px]">
                            <div>
                              <p className="text-muted-foreground">Statut</p>
                              <p className={`font-medium ${statusColor}`}>
                                {job.status === "completed" ? "Terminé" : job.status === "running" ? "En cours" : "Échec"}
                              </p>
                            </div>
                            <div>
                              <p className="text-muted-foreground">Taux de réussite</p>
                              <p className="font-medium">{successRate}%</p>
                            </div>
                            <div>
                              <p className="text-muted-foreground">Lancé le</p>
                              <p className="font-medium">{formatJobDate(job.created_at)}</p>
                            </div>
                            <div>
                              <p className="text-muted-foreground">Terminé le</p>
                              <p className="font-medium">{job.finished_at ? formatJobDate(job.finished_at) : "—"}</p>
                            </div>
                          </div>
                          {job.message_text && (
                            <div>
                              <p className="text-[11px] text-muted-foreground mb-1">Message envoyé</p>
                              <div className="text-xs p-2 rounded-sm bg-background border border-border whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                                {job.message_text}
                              </div>
                            </div>
                          )}
                          {Array.isArray(job.buttons) && job.buttons.length > 0 && (
                            <div>
                              <p className="text-[11px] text-muted-foreground mb-1">Boutons</p>
                              <div className="flex flex-wrap gap-1">
                                {job.buttons.map((b: any, i: number) => (
                                  <span key={i} className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 inline-flex items-center gap-1">
                                    {b.type === "web_app" ? <AppWindow size={10} /> : <Link2 size={10} />}
                                    {b.text || "(sans texte)"}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                          {job.error && (
                            <p className="text-[11px] text-destructive">Erreur : {job.error}</p>
                          )}
                          <div className="flex gap-2 pt-1">
                            <Button variant="outline" size="sm" onClick={() => handleReuseHistory(job)} className="text-xs gap-1 flex-1">
                              <RefreshCw size={12} /> Réutiliser dans le composeur
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => handleDeleteHistory(job.id)} className="text-destructive hover:bg-destructive/10 shrink-0">
                              <Trash2 size={14} />
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* COMPOSE TAB */}
        <TabsContent value="compose" className="mt-0 space-y-4">

      <Card className="mb-4 bg-card card-neon-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Composer l'annonce</CardTitle>
          <CardDescription>
            Ce message sera envoyé à tous les utilisateurs ayant démarré le bot.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Media Upload (photos / vidéos, jusqu'à 9) */}
          <div className="space-y-2">
            <Label>Médias (optionnel — {mediaPreviews.length + libraryMedia.length}/{MAX_MEDIA})</Label>
            {(mediaPreviews.length > 0 || libraryMedia.length > 0) && (
              <div className="grid grid-cols-3 gap-2">
                {mediaPreviews.map((m, i) => (
                  <div key={`up-${i}`} className="relative aspect-square rounded-lg overflow-hidden border border-border bg-secondary/40">
                    {m.type === "video" ? (
                      <video src={m.url} className="w-full h-full object-cover" muted />
                    ) : (
                      <img src={m.url} alt={`Aperçu ${i + 1}`} className="w-full h-full object-cover" />
                    )}
                    <button type="button" onClick={() => removeMedia(i)}
                      className="absolute top-1 right-1 p-1 rounded-full bg-background/80 backdrop-blur-xs text-destructive hover:bg-destructive hover:text-destructive-foreground transition-colors">
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {libraryMedia.map((m, i) => (
                  <div key={`lib-${i}`} className="relative aspect-square rounded-lg overflow-hidden border border-primary/40 bg-secondary/40">
                    {m.type === "video" ? (
                      <div className="w-full h-full bg-black/60 flex items-center justify-center text-white"><Video size={26} /></div>
                    ) : (
                      <img src={m.url} alt={m.name} className="w-full h-full object-cover" />
                    )}
                    <span className="absolute bottom-0 left-0 text-[9px] bg-primary/80 text-primary-foreground px-1.5 py-0.5 rounded-tr-md">Bibliothèque</span>
                    <button type="button"
                      onClick={() => setLibraryMedia((prev) => prev.filter((_, idx) => idx !== i))}
                      className="absolute top-1 right-1 p-1 rounded-full bg-background/80 backdrop-blur-xs text-destructive hover:bg-destructive hover:text-destructive-foreground transition-colors">
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {(mediaPreviews.length + libraryMedia.length) < MAX_MEDIA && (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => fileInputRef.current?.click()}
                  className="h-24 rounded-xl border-2 border-dashed border-border hover:border-primary/50 flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-primary transition-colors">
                  <ImagePlus size={20} />
                  <span className="text-[11px] font-medium">Depuis l'appareil</span>
                  <span className="text-[9px]">{MAX_MEDIA - mediaPreviews.length - libraryMedia.length} restant{MAX_MEDIA - mediaPreviews.length - libraryMedia.length > 1 ? "s" : ""}</span>
                </button>
                <button type="button" onClick={() => setLibraryPickerOpen(true)}
                  className="h-24 rounded-xl border-2 border-dashed border-border hover:border-primary/50 flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-primary transition-colors">
                  <FolderOpen size={20} />
                  <span className="text-[11px] font-medium">Bibliothèque</span>
                  <span className="text-[9px]">Réutilise un file_id</span>
                </button>
              </div>
            )}
            <input ref={fileInputRef} type="file" accept="image/*,video/*" multiple onChange={handleMediaSelect} className="hidden" />
            {libraryMedia.length > 0 && (
              <p className="text-[10px] text-primary/90">
                ⚡ Médias de la bibliothèque : Telegram réutilise le file_id existant → aucun re-upload, egress économisé.
              </p>
            )}
            {(mediaPreviews.length + libraryMedia.length) > 1 && (
              <p className="text-[10px] text-muted-foreground">
                Astuce : avec plusieurs médias, les boutons sont envoyés dans un message complémentaire (limitation Telegram).
              </p>
            )}
          </div>

          {/* Message */}
          <div className="space-y-2">
            <Label htmlFor="announce-msg">Message *</Label>
            <Textarea
              id="announce-msg"
              placeholder="Écrivez votre annonce ici...&#10;&#10;Supporte le HTML: <b>gras</b>, <i>italique</i>, <code>code</code>"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="min-h-[120px] [font-size:16px_!important]"
            />
            <p className="text-xs text-muted-foreground">
              HTML supporté : &lt;b&gt;, &lt;i&gt;, &lt;u&gt;, &lt;code&gt;, &lt;a href="..."&gt;
            </p>
          </div>

          {/* Buttons */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Boutons ({buttons.length}/{MAX_BUTTONS})</Label>
              {buttons.length < MAX_BUTTONS && (
                <Button variant="outline" size="sm" onClick={addButton} className="text-xs gap-1">
                  <Plus size={14} />
                  Ajouter
                </Button>
              )}
            </div>

            {buttons.length > 0 && (
              <p className="text-[10px] text-muted-foreground -mt-1">
                Mettez plusieurs boutons sur la <b>même ligne</b> pour les afficher côte à côte sur Telegram. Utilisez ↑/↓ pour réorganiser.
              </p>
            )}

            {buttons.map((btn, i) => {
              const rowOptions = getRowOptions(i);
              return (
                <div key={i} className="p-3 rounded-lg bg-secondary/50 border border-border space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-muted-foreground font-medium shrink-0">#{i + 1}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => toggleButtonType(i)}
                      className="text-xs gap-1 shrink-0"
                    >
                      {btn.type === "url" ? <Link2 size={12} /> : <AppWindow size={12} />}
                      {btn.type === "url" ? "Lien" : "Mini App"}
                    </Button>
                    <div className="flex items-center gap-1 shrink-0">
                      <Rows3 size={12} className="text-muted-foreground" />
                      <Select
                        value={String(btn.row)}
                        onValueChange={(v) => updateButton(i, "row", Number(v))}
                      >
                        <SelectTrigger className="h-8 w-[110px] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {rowOptions.map((r) => (
                            <SelectItem key={r} value={String(r)} className="text-xs">
                              Ligne {r + 1}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0 ml-auto">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => moveButton(i, -1)}
                        disabled={i === 0}
                        className="h-8 w-8 p-0"
                        title="Monter"
                      >
                        <ArrowUp size={14} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => moveButton(i, 1)}
                        disabled={i === buttons.length - 1}
                        className="h-8 w-8 p-0"
                        title="Descendre"
                      >
                        <ArrowDown size={14} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeButton(i)}
                        className="text-destructive hover:bg-destructive/10 h-8 w-8 p-0"
                        title="Supprimer"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                  <Input
                    placeholder="Texte du bouton"
                    value={btn.text}
                    onChange={(e) => updateButton(i, "text", e.target.value)}
                    className="text-sm"
                  />
                  <Input
                    placeholder={btn.type === "url" ? "https://example.com" : "https://t.me/bot/app"}
                    value={btn.url}
                    onChange={(e) => updateButton(i, "url", e.target.value)}
                    className="text-sm font-mono"
                  />
                </div>
              );
            })}
          </div>

          {/* Save Template */}
          <div className="flex gap-2 pt-2 border-t border-border">
            <Input
              placeholder="Nom du modèle…"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              className="text-sm flex-1"
            />
            <Button variant="outline" onClick={handleSaveTemplate} disabled={savingTemplate || !message.trim() || !templateName.trim()} className="gap-1 shrink-0">
              {savingTemplate ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />}
              Sauvegarder
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Live progress (background job) */}
      {progress && progress.status === "running" && (
        <Card className="mb-4 bg-card card-neon-border">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold flex items-center gap-2">
                <RefreshCw size={14} className="animate-spin text-primary" />
                Envoi en cours…
              </span>
              <span className="text-muted-foreground text-xs">
                {progress.sent + progress.failed} / {progress.total}
              </span>
            </div>
            <div className="h-2 rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${progress.total > 0 ? Math.round(((progress.sent + progress.failed) / progress.total) * 100) : 0}%` }}
              />
            </div>
            <p className="text-[10px] text-muted-foreground">
              L'envoi continue même si vous fermez l'onglet. Revenez ici à tout moment pour suivre la progression.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Result */}
      {result && (
        <Card className="mb-4 bg-card card-neon-border">
          <CardContent className="p-4">
            <div className="flex items-center gap-3 text-sm">
              <span className="text-green-400 font-semibold">✓ {result.sent} envoyé{result.sent > 1 ? "s" : ""}</span>
              {result.failed > 0 && (
                <span className="text-destructive font-semibold">✗ {result.failed} échoué{result.failed > 1 ? "s" : ""}</span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Bot selector */}
      {(mainBotAvailable || backupBotAvailable) && (
        <div className="space-y-2 mb-3">
          <Label className="text-xs flex items-center gap-1.5">
            <Bot size={14} />
            Bot émetteur
          </Label>
          {mainBotAvailable && backupBotAvailable ? (
            <Select value={botTarget} onValueChange={(v) => setBotTarget(v as "main" | "backup")}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="main">Bot principal</SelectItem>
                <SelectItem value="backup">Bot de secours</SelectItem>
              </SelectContent>
            </Select>
          ) : (
            <p className="text-xs text-muted-foreground px-1">
              Envoi via le {botTarget === "backup" ? "bot de secours" : "bot principal"} (seul bot configuré)
            </p>
          )}
        </div>
      )}

      {/* Send */}
      <Button
        onClick={handleSend}
        disabled={sending || !message.trim() || (!mainBotAvailable && !backupBotAvailable)}
        className="w-full gap-2"
        size="lg"
      >
        {sending ? <RefreshCw size={18} className="animate-spin" /> : <Send size={18} />}
        {sending ? "Envoi en cours..." : `Envoyer via ${botTarget === "backup" ? "bot de secours" : "bot principal"}`}
      </Button>
        </TabsContent>
      </Tabs>

      <MediaLibraryPicker
        open={libraryPickerOpen}
        onClose={() => setLibraryPickerOpen(false)}
        accept="all"
        multiple
        max={MAX_MEDIA - mediaFiles.length - libraryMedia.length}
        onSelect={(items) => setLibraryMedia((prev) => [...prev, ...items].slice(0, MAX_MEDIA))}
      />
    </div>
  );
};

export default AdminTelegramAnnounce;
