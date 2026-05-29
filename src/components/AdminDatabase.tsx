import { useState, useRef } from "react";
import { ArrowLeft, Database, Download, Upload, Loader2, CheckCircle2, AlertTriangle, HardDrive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface AdminDatabaseProps {
  onBack: () => void;}

const AdminDatabase = ({ onBack }: AdminDatabaseProps) => {
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exportingStorage, setExportingStorage] = useState(false);
  const [importingStorage, setImportingStorage] = useState(false);
  const [lastExport, setLastExport] = useState<string | null>(null);
  const [lastStorageExport, setLastStorageExport] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<Record<string, { inserted: number; error?: string }> | null>(null);
  const [storageImportResult, setStorageImportResult] = useState<Record<string, { uploaded: number; errors: number }> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const storageFileInputRef = useRef<HTMLInputElement>(null);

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

  const handleExportStorage = async () => {
    setExportingStorage(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-database", {
        body: { action: "export_storage", token },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur export storage");
      const blob = new Blob([JSON.stringify(data.storage, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `backup_storage_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setLastStorageExport(data.exported_at);
      toast.success("Export storage terminé !");
    } catch (e: any) {
      toast.error(e.message || "Erreur lors de l'export storage");
    } finally {
      setExportingStorage(false);
    }
  };

  const handleImportStorage = async (file: File) => {
    setImportingStorage(true);
    setStorageImportResult(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Format de fichier invalide");
      const token = localStorage.getItem("plugs_market_token");
      const { data, error } = await supabase.functions.invoke("admin-database", {
        body: { action: "import_storage", token, storage: parsed },
      });
      if (error || !data?.success) throw new Error(data?.error || "Erreur import storage");
      setStorageImportResult(data.results);
      toast.success("Import storage terminé !");
    } catch (e: any) {
      toast.error(e.message || "Erreur lors de l'import storage");
    } finally {
      setImportingStorage(false);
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

  const onStorageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.name.endsWith(".json")) { toast.error("Seuls les fichiers .json sont acceptés"); return; }
      handleImportStorage(file);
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
              <Button variant="destructive" onClick={() => fileInputRef.current?.click()} disabled={importing || false} className="w-full">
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

      {/* Separator */}
      <div className="flex items-center gap-3 my-6">
        <HardDrive className="text-primary" size={20} />
        <h2 className="font-display text-lg font-bold neon-text">Fichiers (Storage)</h2>
      </div>

      {/* Storage Export */}
      <Card className="card-neon-border mb-4">
        <CardContent className="p-5">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-xl bg-primary/10">
              <Download className="text-primary" size={24} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground mb-1">Exporter les fichiers</h3>
              <p className="text-sm text-muted-foreground mb-3">
                Télécharge toutes les images et fichiers (produits, bannières, etc.).
              </p>
              <Button onClick={handleExportStorage} disabled={exportingStorage} className="w-full">
                {exportingStorage ? <><Loader2 className="animate-spin mr-2" size={16} />Export en cours…</> : <><Download size={16} className="mr-2" />Exporter les fichiers</>}
              </Button>
              {lastStorageExport && (
                <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1">
                  <CheckCircle2 size={12} className="text-green-500" />
                  Dernier export : {new Date(lastStorageExport).toLocaleString("fr-FR")}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Storage Import */}
      <Card className="card-neon-border mb-4">
        <CardContent className="p-5">
          <div className="flex items-start gap-4">
            <div className="p-3 rounded-xl bg-destructive/10">
              <Upload className="text-destructive" size={24} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground mb-1">Importer les fichiers</h3>
              <p className="text-sm text-muted-foreground mb-1">Restaure les fichiers exportés précédemment.</p>
              <p className="text-xs text-destructive font-medium mb-3 flex items-center gap-1">
                <AlertTriangle size={12} />Attention : écrase les fichiers existants.
              </p>
              <input ref={storageFileInputRef} type="file" accept=".json" className="hidden" onChange={onStorageFileChange} />
              <Button variant="destructive" onClick={() => storageFileInputRef.current?.click()} disabled={importingStorage || false} className="w-full">
                {importingStorage ? <><Loader2 className="animate-spin mr-2" size={16} />Import en cours…</> : <><Upload size={16} className="mr-2" />Importer les fichiers</>}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Storage Import Results */}
      {storageImportResult && (
        <Card className="card-neon-border">
          <CardContent className="p-5">
            <h3 className="font-semibold text-foreground mb-3 flex items-center gap-2">
              <CheckCircle2 size={16} className="text-green-500" />Résultat — Fichiers
            </h3>
            <div className="space-y-1 text-sm">
              {Object.entries(storageImportResult).map(([bucket, info]) => (
                <div key={bucket} className="flex justify-between items-center py-1 border-b border-border/40 last:border-0">
                  <span className="text-muted-foreground font-mono text-xs">{bucket}</span>
                  <span className={info.errors > 0 ? "text-destructive text-xs" : "text-green-500 text-xs"}>
                    {info.uploaded} fichiers{info.errors > 0 ? ` (${info.errors} erreurs)` : ""}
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