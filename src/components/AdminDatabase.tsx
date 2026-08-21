import { useState, useRef } from "react";
import { ArrowLeft, Database, Download, Upload, Loader2, CheckCircle2, AlertTriangle, KeyRound, ShieldAlert, CalendarClock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { adminDatabaseAction } from "@/lib/database/database-admin.functions";
import AdminAutoBackup from "./AdminAutoBackup";
import AdminCronJobs from "./AdminCronJobs";
import { toast } from "sonner";
import { rotateEncryptionInvoke } from "@/lib/commerce/commerce-admin-client";

interface AdminDatabaseProps {
  onBack: () => void;
}

type RotateResult = {
  totalRotated: number;
  totalFailed: number;
  results: Record<string, { total: number; rotated: number; failed: number; errors: string[] }>;
  next_step?: string;
};

const AdminDatabase = ({ onBack }: AdminDatabaseProps) => {
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [lastExport, setLastExport] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<Record<string, { inserted: number; error?: string }> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [oldKey, setOldKey] = useState("");
  const [newKey, setNewKey] = useState("");
  const [newKeyConfirm, setNewKeyConfirm] = useState("");
  const [rotating, setRotating] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [rotateResult, setRotateResult] = useState<RotateResult | null>(null);

  const handleRotate = async () => {
    setConfirmOpen(false);
    setRotating(true);
    setRotateResult(null);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await rotateEncryptionInvoke({
        body: { action: "rotate", token, old_key: oldKey.trim(), new_key: newKey.trim() },
      });
      if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur rotation");
      setRotateResult(data);
      if (data.totalFailed > 0) {
        toast.warning(`Rotation partielle : ${data.totalRotated} OK, ${data.totalFailed} échecs`);
      } else {
        toast.success(`Rotation terminée : ${data.totalRotated} champs rechiffrés`);
      }
      setOldKey(""); setNewKey(""); setNewKeyConfirm("");
    } catch (e: any) {
      toast.error(e.message || "Erreur lors de la rotation");
    } finally {
      setRotating(false);
    }
  };

  const canRotate = oldKey.trim().length >= 16 && newKey.trim().length >= 16 && newKey === newKeyConfirm && oldKey !== newKey;

  const handleExport = async () => {
    setExporting(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const data: any = await adminDatabaseAction({ data: { action: "export", token } });
      if (!data?.success) throw new Error(data?.error || "Erreur export");
      const blob = new Blob([JSON.stringify(data.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `backup_db_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setLastExport(data.exported_at);
      toast.success("Export base de données terminé !");
    } catch (e: any) {
      toast.error(e.message || "Erreur lors de l'export");
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async (file: File) => {
    setImporting(true);
    setImportResult(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Format de fichier invalide");
      const token = localStorage.getItem("plugs_market_token");
      const data: any = await adminDatabaseAction({ data: { action: "import", token, data: parsed } });
      if (!data?.success) throw new Error(data?.error || "Erreur import");
      setImportResult(data.results);
      toast.success("Import base de données terminé !");
    } catch (e: any) {
      toast.error(e.message || "Erreur lors de l'import");
    } finally {
      setImporting(false);
    }
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.name.endsWith(".json")) { toast.error("Seuls les fichiers .json sont acceptés"); return; }
      handleImport(file);
    }
    e.target.value = "";
  };

  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0">
          <ArrowLeft size={20} />
        </Button>
        <Database className="text-primary" size={24} />
        <h2 className="font-display text-xl font-bold neon-text">Base de données</h2>
      </div>

      {/* DB Export */}
      <Card className="card-neon-border mb-4">
        <CardContent className="p-5">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-xl bg-primary/10">
              <Download className="text-primary" size={24} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground mb-1">Exporter la base</h3>
              <p className="text-sm text-muted-foreground mb-3">
                Télécharge l'intégralité des données au format JSON.
              </p>
              <Button onClick={handleExport} disabled={exporting} className="w-full">
                {exporting ? <><Loader2 className="animate-spin mr-2" size={16} />Export en cours…</> : <><Download size={16} className="mr-2" />Exporter les données</>}
              </Button>
              {lastExport && (
                <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1">
                  <CheckCircle2 size={12} className="text-green-500" />
                  Dernier export : {new Date(lastExport).toLocaleString("fr-FR")}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Sauvegarde auto Google Drive */}
      <AdminAutoBackup />

      {/* Tâches planifiées (auto-déploiement après remix) */}
      <AdminCronJobs />


      {/* DB Import */}
      <Card className="card-neon-border mb-4">
        <CardContent className="p-5">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-xl bg-destructive/10">
              <Upload className="text-destructive" size={24} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground mb-1">Importer une sauvegarde</h3>
              <p className="text-sm text-muted-foreground mb-1">Restaure un fichier JSON exporté précédemment.</p>
              <p className="text-xs text-destructive font-medium mb-3 flex items-center gap-1">
                <AlertTriangle size={12} />Attention : écrase toutes les données existantes.
              </p>
              <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={onFileChange} />
              <Button variant="destructive" onClick={() => fileInputRef.current?.click()} disabled={importing} className="w-full">
                {importing ? <><Loader2 className="animate-spin mr-2" size={16} />Import en cours…</> : <><Upload size={16} className="mr-2" />Importer les données</>}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* DB Import Results */}
      {importResult && (
        <Card className="card-neon-border mb-4">
          <CardContent className="p-5">
            <h3 className="font-semibold text-foreground mb-3 flex items-center gap-2">
              <CheckCircle2 size={16} className="text-green-500" />Résultat — Base de données
            </h3>
            <div className="space-y-1 max-h-60 overflow-y-auto text-sm">
              {Object.entries(importResult).map(([table, info]) => (
                <div key={table} className="flex justify-between items-center py-1 border-b border-border/40 last:border-0">
                  <span className="text-muted-foreground font-mono text-xs">{table}</span>
                  <span className={info.error ? "text-destructive text-xs" : "text-green-500 text-xs"}>
                    {info.error ? "Erreur" : `${info.inserted} lignes`}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
      {/* Rotation clé de chiffrement */}
      <Card className="card-neon-border mb-4 border-amber-500/40">
        <CardContent className="p-5">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-xl bg-amber-500/10">
              <KeyRound className="text-amber-500" size={24} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground mb-1">Rotation clé de chiffrement</h3>
              <p className="text-sm text-muted-foreground mb-2">
                Rechiffre toutes les données sensibles (wallets, adresses livraison, tchat) avec une nouvelle clé AES-256-GCM.
              </p>
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 mb-3 flex gap-2 text-xs text-amber-200">
                <ShieldAlert size={14} className="shrink-0 mt-0.5" />
                <div>
                  <strong>Étapes :</strong>
                  <ol className="list-decimal list-inside mt-1 space-y-0.5">
                    <li>Exportez la base ci-dessus (sauvegarde de secours).</li>
                    <li>Lancez la rotation avec l'ancienne + nouvelle clé.</li>
                    <li>Une fois terminée, mettez à jour le secret <code className="bg-black/30 px-1 rounded-sm">AES_ENCRYPTION_KEY</code> dans Paramètres Cloud.</li>
                  </ol>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <Label htmlFor="old-key" className="text-xs">Ancienne clé (actuelle)</Label>
                  <Input id="old-key" type="password" value={oldKey} onChange={(e) => setOldKey(e.target.value)}
                    placeholder="Clé hex 64 caractères ou passphrase" autoComplete="off" />
                </div>
                <div>
                  <Label htmlFor="new-key" className="text-xs">Nouvelle clé</Label>
                  <Input id="new-key" type="password" value={newKey} onChange={(e) => setNewKey(e.target.value)}
                    placeholder="Nouvelle clé (≥ 16 caractères)" autoComplete="off" />
                </div>
                <div>
                  <Label htmlFor="new-key-confirm" className="text-xs">Confirmer la nouvelle clé</Label>
                  <Input id="new-key-confirm" type="password" value={newKeyConfirm} onChange={(e) => setNewKeyConfirm(e.target.value)}
                    placeholder="Retapez la nouvelle clé" autoComplete="off" />
                  {newKeyConfirm && newKey !== newKeyConfirm && (
                    <p className="text-xs text-destructive mt-1">Les nouvelles clés ne correspondent pas.</p>
                  )}
                </div>
                <Button
                  variant="destructive"
                  onClick={() => setConfirmOpen(true)}
                  disabled={!canRotate || rotating}
                  className="w-full"
                >
                  {rotating ? <><Loader2 className="animate-spin mr-2" size={16} />Rotation en cours…</> : <><KeyRound size={16} className="mr-2" />Lancer la rotation</>}
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Résultat rotation */}
      {rotateResult && (
        <Card className="card-neon-border mb-4">
          <CardContent className="p-5">
            <h3 className="font-semibold text-foreground mb-3 flex items-center gap-2">
              <CheckCircle2 size={16} className={rotateResult.totalFailed === 0 ? "text-green-500" : "text-amber-500"} />
              Résultat — Rotation chiffrement
            </h3>
            <div className="text-sm mb-3">
              <span className="text-green-500 font-semibold">{rotateResult.totalRotated}</span> champs rechiffrés,{" "}
              <span className={rotateResult.totalFailed > 0 ? "text-destructive font-semibold" : "text-muted-foreground"}>
                {rotateResult.totalFailed} échecs
              </span>
            </div>
            <div className="space-y-1 max-h-60 overflow-y-auto text-sm">
              {Object.entries(rotateResult.results).map(([table, r]) => (
                <div key={table} className="py-1 border-b border-border/40 last:border-0">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground font-mono text-xs">{table}</span>
                    <span className={r.failed > 0 ? "text-amber-500 text-xs" : "text-green-500 text-xs"}>
                      {r.rotated}/{r.total} OK{r.failed > 0 ? ` · ${r.failed} échecs` : ""}
                    </span>
                  </div>
                  {r.errors.length > 0 && (
                    <ul className="mt-1 ml-2 text-xs text-destructive/80 list-disc list-inside">
                      {r.errors.slice(0, 3).map((err, i) => <li key={i} className="truncate">{err}</li>)}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            {rotateResult.next_step && (
              <div className="mt-3 p-3 rounded-lg bg-primary/10 border border-primary/30 text-xs text-primary-foreground/90">
                <strong>Prochaine étape :</strong> {rotateResult.next_step}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <ShieldAlert className="text-amber-500" size={20} />
              Confirmer la rotation de clé
            </AlertDialogTitle>
            <AlertDialogDescription>
              Cette opération va rechiffrer toutes les données sensibles. Avez-vous bien exporté la base avant ?
              Une fois lancée, vous devrez immédiatement mettre à jour le secret <code>AES_ENCRYPTION_KEY</code>
              pour que les fonctions backend utilisent la nouvelle clé.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={handleRotate}>Lancer la rotation</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminDatabase;
