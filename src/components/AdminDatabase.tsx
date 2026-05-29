import { useState, useRef } from "react";
import { ArrowLeft, Database, Download, Upload, Loader2, CheckCircle2, AlertTriangle, KeyRound, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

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
      const { data, error } = await supabase.functions.invoke("admin-rotate-encryption", {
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
      const { data, error } = await supabase.functions.invoke("admin-database", {
        body: { action: "export", token },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur export");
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
      const { data, error } = await supabase.functions.invoke("admin-database", {
        body: { action: "import", token, data: parsed },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur import");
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
    <div className="px-4 py-6 pb-28 max-w-2xl mx-auto">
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
    </div>
  );
};

export default AdminDatabase;
