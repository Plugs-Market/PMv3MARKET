import { useEffect, useRef, useState } from "react";
import { adminBackupInvoke } from "@/lib/backup/backup-client";
import {
  Cloud, Loader2, PlayCircle, Save, CheckCircle2, AlertTriangle, RefreshCw, Images, DownloadCloud, Database,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";

type Settings = {
  id?: string;
  enabled: boolean;
  frequency_hours: number;
  retention_count: number;
  drive_folder_name: string;
  drive_folder_id: string | null;
  media_buckets: string[] | null;
  last_run_at: string | null;
  last_media_run_at: string | null;
  last_status: string | null;
  last_error: string | null;
};

type HistoryEntry = {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  kind?: string | null;
  size_bytes: number | null;
  file_name: string | null;
  drive_view_link: string | null;
  trigger: string;
  error: string | null;
  media_uploaded?: number | null;
  media_pending?: number | null;
  summary?: any;
  phase?: string | null;
  progress_percent?: number | null;
  tables_done?: number | null;
  tables_total?: number | null;
  rows_done?: number | null;
  media_done?: number | null;
  media_total?: number | null;
  updated_at?: string | null;
};

const formatDuration = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 60) return `${Math.ceil(seconds)} s`;
  return `${Math.floor(seconds / 60)} min ${Math.ceil(seconds % 60)} s`;
};

const formatSize = (b: number | null) => {
  if (!b) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
};

const AdminAutoBackup = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState<"db" | "media" | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [buckets, setBuckets] = useState<string[]>([]);
  const [clock, setClock] = useState(Date.now());
  const watched = useRef<Set<string>>(new Set());

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await adminBackupInvoke({ body: { action: "get", token } });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      setSettings({ ...data.settings, media_buckets: data.settings?.media_buckets || [] });
      setHistory(data.history);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const loadBuckets = async () => {
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data } = await adminBackupInvoke({ body: { action: "media-buckets", token } });
      if (data?.success) setBuckets((data.buckets || []).map((b: any) => b.name));
    } catch {
      /* la liste reste vide : tous les dossiers seront sauvegardés */
    }
  };

  useEffect(() => { load(); loadBuckets(); }, []);

  const dbRun = history.find((e) => e.status === "running" && (e.kind || "db") === "db") ?? null;
  const mediaRun = history.find((e) => e.status === "running" && e.kind === "media") ?? null;
  const anyRun = dbRun || mediaRun;

  // Suivi des exécutions en cours + notification à la fin.
  useEffect(() => {
    if (!anyRun && !starting) return;
    const timer = window.setInterval(() => {
      setClock(Date.now());
      load(true);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [anyRun?.id, starting]);

  useEffect(() => {
    for (const id of [...watched.current]) {
      const entry = history.find((h) => h.id === id);
      if (!entry || entry.status === "running") continue;
      watched.current.delete(id);
      setStarting(null);
      const isMedia = entry.kind === "media";
      const label = isMedia
        ? `${entry.media_uploaded ?? 0} fichier(s) copié(s)${entry.media_pending ? `, ${entry.media_pending} restant(s)` : ""}`
        : `${entry.file_name} · ${entry.summary?.total_rows ?? 0} lignes · ${entry.summary?.tables_exported ?? 0} tables`;
      if (entry.status === "error") toast.error(entry.error || "La sauvegarde a échoué");
      else if (entry.status === "partial") toast.warning(`Sauvegarde partielle : ${label}`);
      else toast.success(`Sauvegarde terminée : ${label}`);
    }
  }, [history]);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await adminBackupInvoke({
        body: {
          action: "update", token,
          settings: {
            enabled: settings.enabled,
            frequency_hours: settings.frequency_hours,
            retention_count: settings.retention_count,
            drive_folder_name: settings.drive_folder_name,
            media_buckets: settings.media_buckets || [],
          },
        },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message);
      toast.success("Paramètres enregistrés");
      load(true);
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const start = async (kind: "db" | "media") => {
    setStarting(kind);
    setClock(Date.now());
    try {
      const token = localStorage.getItem("plugs_market_token");
      const action = kind === "db" ? "run-now" : "run-media-now";
      toast.info(kind === "db" ? "Sauvegarde de la base lancée" : "Sauvegarde des photos et vidéos lancée");
      let { data, error } = await adminBackupInvoke({ body: { action, token } });
      if (error || !data?.success) throw new Error(data?.error || error?.message);
      if (data.history_id) watched.current.add(data.history_id);

      // Base comme médias : le travail se fait par lots successifs.
      const continueAction = kind === "db" ? "run-continue" : "run-media-continue";
      let guard = 0;
      while (data?.continuing && data.history_id && guard++ < 500) {
        load(true);
        const next = await adminBackupInvoke({
          body: { action: continueAction, token, historyId: data.history_id },
        });
        if (next.error || !next.data?.success) {
          throw new Error(next.data?.error || next.error?.message || "Copie interrompue");
        }
        data = next.data;
      }

      load(true);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setStarting(null);
      load(true);
    }
  };

  const restoreMediaNow = async () => {
    if (!window.confirm("Recopier les photos et vidéos sauvegardées depuis Google Drive vers le site ?")) return;
    setRestoring(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await adminBackupInvoke({ body: { action: "restore-media", token } });
      if (error || !data?.success) throw new Error(data?.error || error?.message);
      toast.success(
        `${data.restored} fichier(s) restauré(s)${data.pending ? ` · ${data.pending} restant(s), relancez` : ""}`,
      );
    } catch (e: any) { toast.error(e.message); }
    finally { setRestoring(false); }
  };

  const toggleBucket = (name: string) => {
    if (!settings) return;
    const cur = settings.media_buckets || [];
    setSettings({
      ...settings,
      media_buckets: cur.includes(name) ? cur.filter((b) => b !== name) : [...cur, name],
    });
  };

  const renderRun = (run: HistoryEntry | null, kind: "db" | "media") => {
    if (!run && starting !== kind) return null;
    const progress = run?.progress_percent ?? 1;
    const elapsed = run ? Math.max(0, (clock - new Date(run.started_at).getTime()) / 1000) : 0;
    const eta = progress > 1 && progress < 100 ? elapsed * ((100 - progress) / progress) : 0;
    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-3 space-y-2" aria-live="polite">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="font-medium truncate">{run?.phase || "Démarrage…"}</span>
          <span className="text-primary font-semibold shrink-0">{progress}%</span>
        </div>
        <Progress value={progress} className="h-2" />
        <div className="flex justify-between gap-3 text-[10px] text-muted-foreground">
          <span>
            {kind === "db"
              ? run?.tables_total
                ? `${run.tables_done ?? 0}/${run.tables_total} tables · ${run.rows_done ?? 0} lignes`
                : "Préparation…"
              : run?.media_total
                ? `${run.media_done ?? 0}/${run.media_total} fichier(s)`
                : "Inventaire…"}
          </span>
          <span className="shrink-0">
            {`Écoulé ${formatDuration(elapsed)}`}
            {eta > 0 ? ` · restant ≈ ${formatDuration(eta)}` : ""}
          </span>
        </div>
      </div>
    );
  };

  if (loading || !settings) {
    return <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>;
  }

  const selectedBuckets = settings.media_buckets || [];
  const dbHistory = history.filter((h) => (h.kind || "db") === "db");
  const mediaHistory = history.filter((h) => h.kind === "media");

  const renderHistory = (entries: HistoryEntry[], kind: "db" | "media") => {
    if (!entries.length) return null;
    return (
      <div className="mt-5 pt-4 border-t border-border/40">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-semibold">Historique</h4>
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => load()}>
            <RefreshCw size={14} />
          </Button>
        </div>
        <div className="space-y-1 max-h-80 overflow-y-auto">
          {entries.map((h) => (
            <div key={h.id} className="rounded-lg border border-border/30 px-3 py-2 text-xs">
              <div className="flex justify-between items-center gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {h.status === "success"
                    ? <CheckCircle2 size={12} className="text-green-500 shrink-0" />
                    : h.status === "error"
                      ? <AlertTriangle size={12} className="text-destructive shrink-0" />
                      : h.status === "partial"
                        ? <AlertTriangle size={12} className="text-amber-500 shrink-0" />
                        : <Loader2 size={12} className="animate-spin text-primary shrink-0" />}
                  <span className="truncate">{new Date(h.started_at).toLocaleString("fr-FR")}</span>
                </div>
                <span className="text-muted-foreground shrink-0">
                  {h.trigger === "auto" ? "Auto" : "Manuel"} · {formatSize(h.size_bytes)}
                </span>
              </div>
              <p className="text-[10px] text-muted-foreground mt-1">
                {kind === "db"
                  ? `${h.summary?.tables_exported ?? 0} tables · ${h.summary?.total_rows ?? 0} lignes`
                  : `${h.media_uploaded ?? 0} fichier(s) copié(s)${h.media_pending ? ` · ${h.media_pending} restant(s)` : ""}`}
              </p>
              {h.error && <p className="text-destructive text-[10px] mt-1 line-clamp-2">{h.error}</p>}
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* ---------------- Base de données ---------------- */}
      <Card className="card-neon-border mb-4 border-cyan-500/30">
        <CardContent className="p-4 sm:p-5">
          <div className="flex items-start gap-4 mb-4">
            <div className="p-3 rounded-xl bg-cyan-500/10">
              <Database className="text-cyan-400" size={24} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground">Sauvegarde de la base de données</h3>
              <p className="text-[11px] text-muted-foreground">Automatique, envoyée sur Google Drive</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-border/40 px-3 py-2">
              <Label htmlFor="bk-enabled" className="cursor-pointer">Activer les sauvegardes automatiques</Label>
              <Switch
                id="bk-enabled"
                checked={settings.enabled}
                onCheckedChange={(v) => setSettings({ ...settings, enabled: v })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Fréquence (heures)</Label>
                <Input
                  type="number" min={1} max={720}
                  value={settings.frequency_hours}
                  onChange={(e) => setSettings({ ...settings, frequency_hours: parseInt(e.target.value) || 24 })}
                />
                <p className="text-[10px] text-muted-foreground mt-1">Ex : 24 = quotidien, 168 = hebdo</p>
              </div>
              <div>
                <Label className="text-xs">Conserver (nombre)</Label>
                <Input
                  type="number" min={1} max={365}
                  value={settings.retention_count}
                  onChange={(e) => setSettings({ ...settings, retention_count: parseInt(e.target.value) || 30 })}
                />
                <p className="text-[10px] text-muted-foreground mt-1">Les plus anciens sont supprimés</p>
              </div>
            </div>

            <div>
              <Label className="text-xs">Dossier Google Drive</Label>
              <Input
                value={settings.drive_folder_name}
                onChange={(e) => setSettings({ ...settings, drive_folder_name: e.target.value })}
                placeholder="PlugsMarket Backups"
              />
              <p className="text-[10px] text-muted-foreground mt-1">
                Créé automatiquement dans ton Drive lors du 1er backup.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button onClick={save} disabled={saving} className="flex-1">
                {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : <Save size={16} className="mr-2" />}
                Enregistrer
              </Button>
              <Button onClick={() => start("db")} disabled={!!dbRun || starting === "db"} variant="secondary" className="flex-1">
                {dbRun || starting === "db"
                  ? <Loader2 className="animate-spin mr-2" size={16} />
                  : <PlayCircle size={16} className="mr-2" />}
                Lancer maintenant
              </Button>
            </div>

            {renderRun(dbRun, "db")}

            {settings.last_run_at && (
              <div className="rounded-lg border border-border/40 px-3 py-2 text-xs">
                <div className="flex flex-wrap justify-between items-center gap-x-2 gap-y-1">
                  <span className="text-muted-foreground">Dernière sauvegarde</span>
                  <span className={settings.last_status === "success" ? "text-green-500" : "text-destructive"}>
                    {settings.last_status === "success"
                      ? <CheckCircle2 size={12} className="inline mr-1" />
                      : <AlertTriangle size={12} className="inline mr-1" />}
                    {new Date(settings.last_run_at).toLocaleString("fr-FR")}
                  </span>
                </div>
                {settings.last_error && (
                  <p className="text-destructive text-[11px] mt-1 truncate">{settings.last_error}</p>
                )}
              </div>
            )}
          </div>

          {renderHistory(dbHistory, "db")}
        </CardContent>
      </Card>

      {/* ---------------- Photos et vidéos ---------------- */}
      <Card className="card-neon-border mb-20 border-fuchsia-500/30">
        <CardContent className="p-4 sm:p-5">
          <div className="flex items-start gap-4 mb-4">
            <div className="p-3 rounded-xl bg-fuchsia-500/10">
              <Images className="text-fuchsia-400" size={24} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground">Sauvegarde des photos et vidéos</h3>
              <p className="text-[11px] text-muted-foreground">Lancement manuel · les fichiers déjà envoyés sont ignorés</p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <Label className="text-xs">Dossiers à sauvegarder</Label>
              <p className="text-[10px] text-muted-foreground mb-2">
                Aucun coché = tous les dossiers. Le choix est conservé pour les prochaines fois.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {buckets.map((b) => (
                  <label
                    key={b}
                    className="flex items-center gap-2 rounded-lg border border-border/40 px-2 py-1.5 text-xs cursor-pointer"
                  >
                    <Checkbox
                      checked={selectedBuckets.includes(b)}
                      onCheckedChange={() => toggleBucket(b)}
                    />
                    <span className="truncate">{b}</span>
                  </label>
                ))}
                {!buckets.length && <p className="text-[10px] text-muted-foreground">Chargement des dossiers…</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button onClick={save} disabled={saving} variant="outline" className="flex-1">
                {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : <Save size={16} className="mr-2" />}
                Enregistrer le choix
              </Button>
              <Button
                onClick={() => start("media")}
                disabled={!!mediaRun || starting === "media"}
                variant="secondary"
                className="flex-1"
              >
                {mediaRun || starting === "media"
                  ? <Loader2 className="animate-spin mr-2" size={16} />
                  : <Cloud size={16} className="mr-2" />}
                Sauvegarder les médias
              </Button>
            </div>

            {renderRun(mediaRun, "media")}

            <div className="rounded-lg border border-border/40 px-3 py-2 space-y-2">
              <p className="text-[11px] text-muted-foreground">
                Les fichiers sont copiés dans le sous-dossier «&nbsp;medias&nbsp;» du dossier Drive, par lots
                successifs jusqu'à la fin. Un fichier déjà envoyé n'est jamais renvoyé.
              </p>
              <Button onClick={restoreMediaNow} disabled={restoring} variant="outline" className="w-full">
                {restoring ? <Loader2 className="animate-spin mr-2" size={16} /> : <DownloadCloud size={16} className="mr-2" />}
                Restaurer les médias depuis Drive
              </Button>
            </div>

            {settings.last_media_run_at && (
              <p className="text-[11px] text-muted-foreground">
                Dernière sauvegarde des médias : {new Date(settings.last_media_run_at).toLocaleString("fr-FR")}
              </p>
            )}
          </div>

          {renderHistory(mediaHistory, "media")}
        </CardContent>
      </Card>
    </>
  );
};

export default AdminAutoBackup;
