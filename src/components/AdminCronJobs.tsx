import { useEffect, useState } from "react";
import { CalendarClock, RefreshCw, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { adminCronAction } from "@/lib/cron/cron.functions";
import { toast } from "sonner";

type Job = {
  jobname: string;
  schedule: string;
  active: boolean;
  target?: string | null;
  last_run?: string | null;
  last_status?: string | null;
};

/**
 * Tâches planifiées : état réel des jobs et bouton de reprogrammation.
 * Après un remix, un simple clic recrée toutes les tâches sur le bon domaine.
 */
const AdminCronJobs = () => {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [config, setConfig] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(true);
  const [repairing, setRepairing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const data: any = await adminCronAction({ data: { action: "list", token } });
      if (data?.ok === false) throw new Error(data?.error || "Erreur de chargement");
      setJobs(Array.isArray(data?.jobs) ? data.jobs : []);
      setConfig(data?.config ?? null);
    } catch (e: any) {
      toast.error(e.message || "Impossible de lire les tâches planifiées");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleRepair = async () => {
    setRepairing(true);
    try {
      const token = localStorage.getItem("plugs_market_token");
      const data: any = await adminCronAction({ data: { action: "repair", token } });
      if (data?.ok === false) throw new Error(data?.reason || data?.error || "Erreur");
      toast.success("Tâches planifiées reprogrammées");
      await load();
    } catch (e: any) {
      toast.error(e.message || "Échec de la reprogrammation");
    } finally {
      setRepairing(false);
    }
  };

  return (
    <Card className="card-neon-border mb-4">
      <CardContent className="p-5">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-primary/10">
            <CalendarClock className="text-primary" size={24} />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-foreground mb-1">Tâches planifiées</h3>
            <p className="text-sm text-muted-foreground mb-3">
              Sauvegarde automatique, confirmations de paiement et automatisations Discord.
              Elles se redéploient toutes seules sur le bon domaine après un remix.
            </p>

            {config?.site_base_url && (
              <p className="text-xs text-muted-foreground mb-2 truncate">
                Domaine utilisé : <span className="font-mono">{config.site_base_url}</span>
              </p>
            )}

            {loading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                <Loader2 className="animate-spin" size={14} />
                Chargement…
              </div>
            ) : jobs.length === 0 ? (
              <p className="text-xs text-amber-400 flex items-center gap-1 mb-3">
                <AlertTriangle size={12} />
                Aucune tâche planifiée — cliquez sur « Réparer les tâches ».
              </p>
            ) : (
              <div className="space-y-1 max-h-60 overflow-y-auto text-sm mb-3">
                {jobs.map((j) => (
                  <div key={j.jobname} className="py-1 border-b border-border/40 last:border-0">
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-muted-foreground font-mono text-xs truncate">{j.jobname}</span>
                      <span className="text-xs shrink-0 font-mono text-primary">{j.schedule}</span>
                    </div>
                    <div className="flex justify-between items-center gap-2 text-[11px] text-muted-foreground">
                      <span>
                        {j.last_run ? new Date(j.last_run).toLocaleString("fr-FR") : "jamais exécutée"}
                      </span>
                      <span className={j.last_status === "succeeded" ? "text-green-500" : j.last_status ? "text-amber-500" : ""}>
                        {j.last_status ?? "—"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <Button onClick={handleRepair} disabled={repairing} className="flex-1">
                {repairing ? (
                  <><Loader2 className="animate-spin mr-2" size={16} />Reprogrammation…</>
                ) : (
                  <><RefreshCw size={16} className="mr-2" />Réparer les tâches</>
                )}
              </Button>
              <Button variant="outline" size="icon" onClick={load} disabled={loading}>
                <CheckCircle2 size={16} />
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default AdminCronJobs;
