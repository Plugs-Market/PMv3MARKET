import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Layers,
  Loader2,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MIGRATIONS_BOOTSTRAP_SQL } from "@/lib/migrations/bootstrap-sql";
import {
  applyPendingMigrations,
  baselineAllMigrations,
  fetchMigrationStatus,
  updateMigrationEntry,
} from "@/lib/migrations/migrations.functions";

type Entry = {
  filename: string;
  state: "applied" | "baseline" | "pending" | "failed" | "running" | "diverged";
  appliedAt?: string | null;
  error?: string | null;
  durationMs?: number | null;
};

type Status = {
  installed: boolean;
  total: number;
  applied: number;
  pending: number;
  failed: number;
  diverged: number;
  entries: Entry[];
};

const STATE_LABEL: Record<Entry["state"], string> = {
  applied: "Appliquée",
  baseline: "Ligne de base",
  pending: "En attente",
  failed: "Échec",
  running: "En cours",
  diverged: "Contenu modifié",
};

const STATE_CLASS: Record<Entry["state"], string> = {
  applied: "text-primary",
  baseline: "text-muted-foreground",
  pending: "text-accent",
  failed: "text-destructive",
  running: "text-accent",
  diverged: "text-destructive",
};

const AdminMigrations = () => {
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const token = typeof window !== "undefined" ? localStorage.getItem("plugs_market_token") : null;

  const load = async () => {
    setLoading(true);
    try {
      const data = (await fetchMigrationStatus({ data: { token } })) as Status;
      setStatus(data);
    } catch (e) {
      toast.error((e as Error)?.message || "Impossible de lire l'état des migrations");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyBootstrap = async () => {
    try {
      await navigator.clipboard.writeText(MIGRATIONS_BOOTSTRAP_SQL);
      toast.success("Bloc d'amorçage copié — colle-le dans Database → Migrations");
    } catch {
      toast.error("Copie impossible, sélectionne le texte manuellement");
    }
  };

  const runPending = async () => {
    setBusy(true);
    try {
      const res = (await applyPendingMigrations({ data: { token } })) as {
        result: { executed: string[]; failed?: { filename: string; error: string } | null };
        status: Status;
      };
      setStatus(res.status);
      if (res.result.failed) {
        toast.error(`Échec sur ${res.result.failed.filename}`);
      } else if (res.result.executed.length === 0) {
        toast.success("Aucune migration en attente");
      } else {
        toast.success(`${res.result.executed.length} migration(s) appliquée(s)`);
      }
    } catch (e) {
      toast.error((e as Error)?.message || "Erreur pendant l'application");
    } finally {
      setBusy(false);
    }
  };

  const baseline = async () => {
    setBusy(true);
    try {
      const res = (await baselineAllMigrations({ data: { token } })) as {
        result: { marked: number };
        status: Status;
      };
      setStatus(res.status);
      toast.success(`${res.result.marked} migration(s) marquée(s) comme déjà appliquées`);
    } catch (e) {
      toast.error((e as Error)?.message || "Erreur pendant l'initialisation");
    } finally {
      setBusy(false);
    }
  };

  const entryAction = async (filename: string, action: "mark_applied" | "retry") => {
    setBusy(true);
    try {
      const res = (await updateMigrationEntry({ data: { token, filename, action } })) as {
        status: Status;
      };
      setStatus(res.status);
      toast.success(action === "retry" ? "Migration remise en attente" : "Migration marquée appliquée");
    } catch (e) {
      toast.error((e as Error)?.message || "Action impossible");
    } finally {
      setBusy(false);
    }
  };

  const visible = status
    ? showAll
      ? status.entries
      : status.entries.filter((e) => e.state !== "applied" && e.state !== "baseline")
    : [];

  return (
    <Card className="card-neon-border mb-4">
      <CardContent className="p-5">
        <div className="flex items-start gap-4 mb-4">
          <div className="p-3 rounded-xl bg-primary/10 shrink-0">
            <Layers className="text-primary" size={22} />
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-base">Migrations SQL</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Les migrations livrées avec le code s'appliquent automatiquement après chaque publication.
              Ce panneau permet de suivre l'état et de forcer l'exécution.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="animate-spin" size={16} /> Lecture de l'état…
          </div>
        ) : !status ? null : !status.installed ? (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 space-y-2">
            <p className="text-sm font-semibold text-destructive flex items-center gap-2">
              <AlertTriangle size={16} /> Moteur non initialisé
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Colle le bloc SQL d'amorçage dans Lovable Cloud (Database → Migrations), une seule fois.
              Ensuite, toutes les futures migrations s'appliqueront toutes seules.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={copyBootstrap} className="gap-2">
                <Copy size={14} /> Copier le bloc d'amorçage
              </Button>
              <Button size="sm" variant="outline" onClick={load} className="gap-2">
                <RefreshCw size={14} /> Revérifier
              </Button>
            </div>
            <pre className="mt-2 rounded-lg bg-muted/30 p-3 text-[10px] leading-relaxed overflow-x-auto max-h-56 overflow-y-auto custom-scrollbar whitespace-pre">
              <code>{MIGRATIONS_BOOTSTRAP_SQL}</code>
            </pre>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
              {[
                { label: "Total", value: status.total, cls: "text-foreground" },
                { label: "Appliquées", value: status.applied, cls: "text-primary" },
                { label: "En attente", value: status.pending, cls: "text-accent" },
                { label: "Échecs", value: status.failed + status.diverged, cls: "text-destructive" },
              ].map((s) => (
                <div key={s.label} className="rounded-xl border border-border/60 bg-muted/20 p-2 text-center">
                  <p className={`font-display text-lg font-bold ${s.cls}`}>{s.value}</p>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 mb-3">
              <Button size="sm" onClick={runPending} disabled={busy} className="gap-2">
                {busy ? <Loader2 className="animate-spin" size={14} /> : <PlayCircle size={14} />}
                Appliquer les migrations en attente
              </Button>
              <Button size="sm" variant="outline" onClick={load} disabled={busy} className="gap-2">
                <RefreshCw size={14} /> Actualiser
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)} className="gap-2">
                {showAll ? "Masquer l'historique" : "Voir tout l'historique"}
              </Button>
            </div>

            {status.pending === status.total && status.total > 0 && (
              <div className="rounded-xl border border-primary/40 bg-primary/10 p-3 mb-3 space-y-2">
                <p className="text-sm font-semibold text-primary flex items-center gap-2">
                  <ShieldCheck size={16} /> Première initialisation
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Ce projet possède déjà son schéma : marque l'existant comme appliqué pour ne rejouer
                  que les futures migrations. À faire <b>avant</b> de synchroniser une nouvelle version.
                </p>
                <Button size="sm" variant="secondary" onClick={baseline} disabled={busy}>
                  Marquer l'existant comme appliqué
                </Button>
              </div>
            )}

            {visible.length === 0 ? (
              <p className="text-xs text-muted-foreground flex items-center gap-2">
                <CheckCircle2 className="text-primary" size={14} /> Base de données à jour.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar pr-1">
                {visible.map((entry) => (
                  <div
                    key={entry.filename}
                    className="rounded-xl border border-border/60 bg-muted/20 p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-mono break-all">{entry.filename}</p>
                      <span className={`text-[10px] font-semibold shrink-0 ${STATE_CLASS[entry.state]}`}>
                        {STATE_LABEL[entry.state]}
                      </span>
                    </div>
                    {entry.error && (
                      <p className="mt-1 text-[10px] text-destructive break-words">{entry.error}</p>
                    )}
                    {(entry.state === "failed" || entry.state === "diverged" || entry.state === "running") && (
                      <div className="flex gap-2 mt-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          disabled={busy}
                          onClick={() => entryAction(entry.filename, "retry")}
                        >
                          Réessayer
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-[11px]"
                          disabled={busy}
                          onClick={() => entryAction(entry.filename, "mark_applied")}
                        >
                          Marquer appliquée
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default AdminMigrations;
