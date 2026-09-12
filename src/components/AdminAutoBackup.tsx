import { useEffect, useState } from "react";
import { adminBackupInvoke } from "@/lib/backup/backup-client";
import { Cloud, Loader2, PlayCircle, Save, CheckCircle2, AlertTriangle, ExternalLink, RefreshCw, Images, DownloadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

type Settings = {
  enabled: boolean;
  frequency_hours: number;
  retention_count: number;
  drive_folder_name: string;
  drive_folder_id: string | null;
  last_run_at: string | null;
  last_status: string | null;
  last_error: string | null;
};

type HistoryEntry = {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  size_bytes: number | null;
  file_name: string | null;
  drive_view_link: string | null;
  trigger: string;
  error: string | null;
  media_uploaded?: number | null;
  media_pending?: number | null;
  summary?: any;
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
  const [running, setRunning] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await adminBackupInvoke({ body: { action: "get", token } });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
      setSettings(data.settings);
      setHistory(data.history);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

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
          },
        },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message);
      toast.success("Paramètres enregistrés");
      load();
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const runNow = async () => {
    setRunning(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await adminBackupInvoke({ body: { action: "run-now", token } });
      if (error || !data?.success) throw new Error(data?.error || error?.message);
      const parts = [
        `${data.file_name} (${formatSize(data.size_bytes)})`,
        `${data.total_rows ?? 0} lignes · ${data.tables_exported ?? 0} tables`,
        `${data.media_uploaded ?? 0} fichier(s) copié(s)${data.media_pending ? `, ${data.media_pending} restant(s)` : ""}`,
      ];
      if (data.status === "partial") toast.warning(`Sauvegarde partielle : ${parts.join(" · ")}`);
      else toast.success(`Sauvegarde réalisée : ${parts.join(" · ")}`);
      load();
    } catch (e: any) { toast.error(e.message); }
    finally { setRunning(false); }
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

  if (loading || !settings) {
    return <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>;
  }

  return (
    <Card className="card-neon-border mb-4 border-cyan-500/30">
      <CardContent className="p-5">
        <div className="flex items-start gap-4 mb-4">
          <div className="p-3 rounded-xl bg-cyan-500/10">
            <Cloud className="text-cyan-400" size={24} />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-foreground">Sauvegarde automatique</h3>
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

          <div className="flex gap-2">
            <Button onClick={save} disabled={saving} className="flex-1">
              {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : <Save size={16} className="mr-2" />}
              Enregistrer
            </Button>
            <Button onClick={runNow} disabled={running} variant="secondary" className="flex-1">
              {running ? <Loader2 className="animate-spin mr-2" size={16} /> : <PlayCircle size={16} className="mr-2" />}
              Lancer maintenant
            </Button>
          </div>

          <div className="rounded-lg border border-border/40 px-3 py-2 space-y-2">
            <p className="text-[11px] text-muted-foreground flex items-start gap-2">
              <Images size={14} className="text-cyan-400 shrink-0 mt-0.5" />
              Les photos, vidéos et pièces jointes sont copiées dans le sous-dossier «&nbsp;medias&nbsp;» du
              dossier Drive, par lots : la première sauvegarde peut nécessiter plusieurs passages.
            </p>
            <Button onClick={restoreMediaNow} disabled={restoring} variant="outline" className="w-full">
              {restoring ? <Loader2 className="animate-spin mr-2" size={16} /> : <DownloadCloud size={16} className="mr-2" />}
              Restaurer les médias depuis Drive
            </Button>
          </div>

          {settings.last_run_at && (
            <div className="rounded-lg border border-border/40 px-3 py-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Dernier backup</span>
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

        {history.length > 0 && (
          <div className="mt-5 pt-4 border-t border-border/40">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-semibold">Historique</h4>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={load}>
                <RefreshCw size={14} />
              </Button>
            </div>
            <div className="space-y-1 max-h-80 overflow-y-auto">
              {history.map((h) => (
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
                  {(h.summary?.total_rows != null || h.media_uploaded != null) && (
                    <p className="text-[10px] text-muted-foreground mt-1">
                      {h.summary?.tables_exported != null && `${h.summary.tables_exported} tables · `}
                      {h.summary?.total_rows != null && `${h.summary.total_rows} lignes · `}
                      {`${h.media_uploaded ?? 0} média(s) copié(s)`}
                      {h.media_pending ? ` · ${h.media_pending} restant(s)` : ""}
                    </p>
                  )}
                  {h.error && <p className="text-destructive text-[10px] mt-1 line-clamp-2">{h.error}</p>}
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default AdminAutoBackup;
