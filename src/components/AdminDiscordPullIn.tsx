import { useEffect, useRef, useState } from "react";
import { discordVerifyInvoke } from "@/lib/discord-verify/discord-verify-client";
import {
  ArrowLeft, UserPlus, RefreshCw, Play, Pause, X, Trash2, History,
  Filter, Users, ChevronRight, CheckCircle2, XCircle, Clock, AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { discordInvoke } from "@/lib/discord/discord-admin-client";

interface Props {
  guildId: string;
  guildName: string;
  onBack: () => void;
}

interface RoleItem { id: string; name: string; color: number; position: number; managed: boolean; }
interface PreviewUser {
  id: string; discord_id: string; discord_username: string | null;
  discord_global_name: string | null; avatar: string | null;
  has_refresh: boolean; present: boolean;
}
interface Job {
  id: string; guild_id: string; guild_name: string | null;
  role_id: string | null; role_name: string | null;
  mode: "all" | "missing" | "selection";
  status: "running" | "paused" | "done" | "cancelled" | "failed";
  delay_ms: number; total: number; processed: number;
  success_count: number; already_in_count: number; fail_count: number; skipped_count: number;
  created_at: string; started_at: string | null; finished_at: string | null;
  last_progress_at: string | null; error: string | null;
}
interface JobItem {
  id: string; discord_id: string; discord_username: string | null;
  discord_global_name: string | null; avatar: string | null;
  status: "pending" | "success" | "already_in" | "failed" | "skipped";
  error_message: string | null; processed_at: string | null; position: number;
}

const AdminDiscordPullIn = ({ guildId, guildName, onBack }: Props) => {
  const sessionToken = localStorage.getItem("plugs_market_token");
  const [view, setView] = useState<"home" | "new" | "job" | "history">("home");
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  // New job state
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [preview, setPreview] = useState<PreviewUser[] | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [mode, setMode] = useState<"all" | "missing" | "selection">("missing");
  const [selectedRoleId, setSelectedRoleId] = useState<string>("none");
  const [delaySec, setDelaySec] = useState<number>(5);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);

  // History
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);

  // Active job tracking
  const [job, setJob] = useState<Job | null>(null);
  const [items, setItems] = useState<JobItem[]>([]);
  const runningRef = useRef(false);
  const stopRef = useRef(false);

  const invoke = async (body: any) => {
    const { data, error } = await discordVerifyInvoke( {
      body: { ...body, session_token: sessionToken },
    });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(data.error);
    return data;
  };

  // ---- Home: load history ----
  const loadJobs = async () => {
    setLoadingJobs(true);
    try {
      const data = await invoke({ action: "pull_list_jobs", guild_id: guildId });
      setJobs(data.jobs || []);
    } catch (e: any) { toast.error(e.message); }
    finally { setLoadingJobs(false); }
  };

  useEffect(() => { loadJobs(); /* eslint-disable-next-line */ }, [guildId]);

  // ---- New job: load preview + roles ----
  const loadPreviewAndRoles = async () => {
    setLoadingPreview(true);
    try {
      const [p, r] = await Promise.all([
        invoke({ action: "pull_preview", guild_id: guildId }),
        discordInvoke({ body: { action: "list_roles", session_token: sessionToken, guild_id: guildId } }).then((res) => {
          if (res.error || res.data?.error) throw new Error(res.data?.error || res.error?.message);
          return res.data;
        }),
      ]);
      setPreview(p.users || []);
      const assignable = (r.roles || []).filter((rl: RoleItem) => !rl.managed && rl.name !== "@everyone");
      assignable.sort((a: RoleItem, b: RoleItem) => b.position - a.position);
      setRoles(assignable);
      setSelectedIds(new Set());
    } catch (e: any) { toast.error(e.message); }
    finally { setLoadingPreview(false); }
  };

  useEffect(() => {
    if (view === "new" && !preview) loadPreviewAndRoles();
    // eslint-disable-next-line
  }, [view]);

  // ---- Polling (server-side runner; we only watch progress) ----
  const loadJob = async (jobId: string) => {
    const data = await invoke({ action: "pull_get_job", job_id: jobId });
    setJob(data.job);
    setItems(data.items || []);
    return data.job as Job;
  };

  const ensureRunner = async (jobId: string) => {
    try { await invoke({ action: "pull_start_runner", job_id: jobId }); } catch { /* ignore */ }
  };

  const startPolling = (jobId: string) => {
    if (runningRef.current) return;
    runningRef.current = true;
    stopRef.current = false;
    (async () => {
      let staleTicks = 0;
      let lastProcessed = -1;
      while (!stopRef.current) {
        try {
          const j = await loadJob(jobId);
          if (j.status !== "running") break;
          // Si pas de progression depuis 20s, relance le runner (au cas où il serait mort)
          if (j.processed === lastProcessed) {
            staleTicks++;
            if (staleTicks >= 4) { await ensureRunner(jobId); staleTicks = 0; }
          } else {
            staleTicks = 0;
            lastProcessed = j.processed;
          }
        } catch { /* ignore transient */ }
        await new Promise((r) => setTimeout(r, 5000));
      }
      runningRef.current = false;
    })();
  };

  const openJob = async (jobId: string, autoStart = false) => {
    setActiveJobId(jobId);
    setView("job");
    try {
      const j = await loadJob(jobId);
      if (j.status === "running") {
        if (autoStart) await ensureRunner(jobId);
        else await ensureRunner(jobId); // toujours s'assurer qu'un runner est vivant
        startPolling(jobId);
      }
    } catch (e: any) { toast.error(e.message); }
  };

  useEffect(() => {
    return () => { stopRef.current = true; };
  }, []);

  // ---- Actions ----
  const handleCreate = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const role = roles.find((r) => r.id === selectedRoleId);
      const payload: any = {
        action: "pull_create_job",
        guild_id: guildId,
        guild_name: guildName,
        role_id: role?.id || null,
        role_name: role?.name || null,
        mode,
        delay_ms: Math.max(2, Math.min(60, delaySec)) * 1000,
      };
      if (mode === "selection") {
        if (selectedIds.size === 0) { toast.error("Sélectionnez au moins un utilisateur"); setCreating(false); return; }
        payload.selected_user_ids = Array.from(selectedIds);
      }
      const data = await invoke(payload);
      toast.success(`Job créé — ${data.job.total} utilisateur(s) à traiter`);
      await openJob(data.job.id, true);
    } catch (e: any) { toast.error(e.message); }
    finally { setCreating(false); }
  };

  const handlePause = async () => {
    if (!job) return;
    stopRef.current = true;
    try { await invoke({ action: "pull_cancel_job", job_id: job.id }); toast.info("Job annulé"); await loadJob(job.id); }
    catch (e: any) { toast.error(e.message); }
  };

  const handleResume = async () => {
    if (!job) return;
    try {
      await invoke({ action: "pull_resume_job", job_id: job.id });
      const j = await loadJob(job.id);
      if (j.status === "running") startPolling(j.id);
    } catch (e: any) { toast.error(e.message); }
  };


  const handleDeleteJob = async (jobId: string) => {
    if (!confirm("Supprimer définitivement ce job ?")) return;
    try {
      await invoke({ action: "pull_delete_job", job_id: jobId });
      toast.success("Job supprimé");
      if (activeJobId === jobId) { setView("home"); setActiveJobId(null); setJob(null); }
      loadJobs();
    } catch (e: any) { toast.error(e.message); }
  };

  // ---- Render helpers ----
  const fmtDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—";

  const statusBadge = (s: Job["status"]) => {
    const map: Record<Job["status"], { c: string; label: string }> = {
      running: { c: "bg-primary/20 text-primary", label: "En cours" },
      paused: { c: "bg-amber-500/20 text-amber-400", label: "En pause" },
      done: { c: "bg-emerald-500/20 text-emerald-400", label: "Terminé" },
      cancelled: { c: "bg-muted text-muted-foreground", label: "Annulé" },
      failed: { c: "bg-red-500/20 text-red-400", label: "Échec" },
    };
    const m = map[s];
    return <span className={`px-2 py-0.5 rounded-sm text-[10px] font-bold uppercase ${m.c}`}>{m.label}</span>;
  };

  const itemStatusIcon = (s: JobItem["status"]) => {
    if (s === "success") return <CheckCircle2 size={14} className="text-emerald-400" />;
    if (s === "already_in") return <CheckCircle2 size={14} className="text-cyan-400" />;
    if (s === "failed") return <XCircle size={14} className="text-red-400" />;
    if (s === "skipped") return <AlertTriangle size={14} className="text-amber-400" />;
    return <Clock size={14} className="text-muted-foreground" />;
  };

  // ===== VIEWS =====
  if (view === "job" && activeJobId) {
    const pct = job && job.total > 0 ? Math.round((job.processed / job.total) * 100) : 0;
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={() => { stopRef.current = true; setView("home"); loadJobs(); }}><ArrowLeft size={20} /></Button>
          <UserPlus className="text-primary" size={22} />
          <h2 className="font-display text-lg font-bold neon-text flex-1 truncate">Pull In — Détails</h2>
          <Button variant="ghost" size="icon" onClick={() => loadJob(activeJobId)}><RefreshCw size={18} /></Button>
        </div>

        {job && (
          <>
            <Card className="bg-card card-neon-border mb-4">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold">{job.guild_name || guildName}</div>
                  {statusBadge(job.status)}
                </div>
                {job.role_name && <div className="text-xs text-muted-foreground">Rôle : <span className="text-foreground">{job.role_name}</span></div>}
                <div className="text-xs text-muted-foreground">
                  Mode : <span className="text-foreground">{job.mode === "all" ? "Tous" : job.mode === "missing" ? "Absents seulement" : "Sélection"}</span>
                  {" • "}Délai : <span className="text-foreground">{(job.delay_ms / 1000).toFixed(1)}s</span>
                </div>
                {job.error && (
                  <div className="text-xs p-2 rounded-sm bg-red-500/10 border border-red-500/30 text-red-400">{job.error}</div>
                )}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-muted-foreground">Progression</span>
                    <span className="font-mono">{job.processed} / {job.total} ({pct}%)</span>
                  </div>
                  <div className="h-2 rounded-full bg-secondary overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-primary to-accent transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center text-xs">
                  <div className="rounded-sm bg-emerald-500/10 border border-emerald-500/30 p-2">
                    <div className="text-emerald-400 font-bold text-lg">{job.success_count}</div>
                    <div className="text-muted-foreground">Ajoutés</div>
                  </div>
                  <div className="rounded-sm bg-cyan-500/10 border border-cyan-500/30 p-2">
                    <div className="text-cyan-400 font-bold text-lg">{job.already_in_count}</div>
                    <div className="text-muted-foreground">Déjà là</div>
                  </div>
                  <div className="rounded-sm bg-red-500/10 border border-red-500/30 p-2">
                    <div className="text-red-400 font-bold text-lg">{job.fail_count}</div>
                    <div className="text-muted-foreground">Échecs</div>
                  </div>
                  <div className="rounded-sm bg-amber-500/10 border border-amber-500/30 p-2">
                    <div className="text-amber-400 font-bold text-lg">{job.skipped_count}</div>
                    <div className="text-muted-foreground">Ignorés</div>
                  </div>
                </div>
                <div className="flex gap-2">
                  {job.status === "running" && (
                    <Button size="sm" variant="outline" className="flex-1 gap-1.5" onClick={handlePause}>
                      <X size={14} /> Arrêter
                    </Button>
                  )}
                  {(job.status === "paused" || job.status === "failed") && (
                    <Button size="sm" className="flex-1 gap-1.5" onClick={handleResume}>
                      <Play size={14} /> Reprendre
                    </Button>
                  )}
                  {(job.status === "done" || job.status === "cancelled" || job.status === "failed") && (
                    <Button size="sm" variant="outline" className="flex-1 gap-1.5 text-destructive border-destructive/30" onClick={() => handleDeleteJob(job.id)}>
                      <Trash2 size={14} /> Supprimer
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="space-y-2">
              {items.map((it) => (
                <div key={it.id} className="flex items-center gap-2 p-2 rounded-lg bg-card border border-border text-xs">
                  {it.avatar ? (
                    <img src={it.avatar} alt="" className="w-7 h-7 rounded-full shrink-0" />
                  ) : <div className="w-7 h-7 rounded-full bg-secondary shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{it.discord_global_name || it.discord_username || it.discord_id}</div>
                    {it.error_message && <div className="text-[10px] text-red-400 truncate">{it.error_message}</div>}
                  </div>
                  {itemStatusIcon(it.status)}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  if (view === "history") {
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={() => setView("home")}><ArrowLeft size={20} /></Button>
          <History className="text-primary" size={22} />
          <h2 className="font-display text-lg font-bold neon-text flex-1">Historique Pull In</h2>
          <Button variant="ghost" size="icon" onClick={loadJobs}><RefreshCw size={18} className={loadingJobs ? "animate-spin" : ""} /></Button>
        </div>
        {jobs.length === 0 ? (
          <p className="text-center text-muted-foreground py-8">Aucun job pour ce serveur</p>
        ) : (
          <div className="space-y-2">
            {jobs.map((j) => (
              <Card key={j.id} className="bg-card card-neon-border cursor-pointer hover:border-primary transition" onClick={() => openJob(j.id, false)}>
                <CardContent className="p-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-muted-foreground">{fmtDate(j.created_at)}</span>
                    {statusBadge(j.status)}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{j.mode === "all" ? "Tous" : j.mode === "missing" ? "Absents seulement" : "Sélection"}{j.role_name ? ` • ${j.role_name}` : ""}</div>
                      <div className="text-muted-foreground">
                        ✅ {j.success_count} • ✓ {j.already_in_count} • ✗ {j.fail_count} / {j.total}
                      </div>
                    </div>
                    <ChevronRight size={16} className="text-muted-foreground shrink-0" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (view === "new") {
    const absent = preview?.filter((u) => !u.present) || [];
    const present = preview?.filter((u) => u.present) || [];
    return (
      <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Button variant="ghost" size="icon" onClick={() => setView("home")}><ArrowLeft size={20} /></Button>
          <UserPlus className="text-primary" size={22} />
          <h2 className="font-display text-lg font-bold neon-text flex-1">Nouveau Pull In</h2>
          <Button variant="ghost" size="icon" onClick={loadPreviewAndRoles} disabled={loadingPreview}>
            <RefreshCw size={18} className={loadingPreview ? "animate-spin" : ""} />
          </Button>
        </div>

        {loadingPreview && !preview ? (
          <p className="text-center text-muted-foreground py-8">Analyse des utilisateurs vérifiés…</p>
        ) : (
          <>
            <Card className="bg-card card-neon-border mb-4">
              <CardContent className="p-4 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-sm bg-primary/10 border border-primary/30 p-2">
                  <div className="text-primary font-bold text-lg">{preview?.length || 0}</div>
                  <div className="text-muted-foreground">Vérifiés</div>
                </div>
                <div className="rounded-sm bg-emerald-500/10 border border-emerald-500/30 p-2">
                  <div className="text-emerald-400 font-bold text-lg">{present.length}</div>
                  <div className="text-muted-foreground">Présents</div>
                </div>
                <div className="rounded-sm bg-red-500/10 border border-red-500/30 p-2">
                  <div className="text-red-400 font-bold text-lg">{absent.length}</div>
                  <div className="text-muted-foreground">Absents</div>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card card-neon-border mb-4">
              <CardContent className="p-4 space-y-3">
                <div>
                  <Label className="text-xs">Cible</Label>
                  <Select value={mode} onValueChange={(v: any) => setMode(v)}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="missing">Absents seulement ({absent.length})</SelectItem>
                      <SelectItem value="all">Tous les vérifiés ({preview?.length || 0})</SelectItem>
                      <SelectItem value="selection">Sélection manuelle</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs">Rôle à attribuer (optionnel)</Label>
                  <Select value={selectedRoleId} onValueChange={setSelectedRoleId}>
                    <SelectTrigger className="mt-1"><SelectValue placeholder="Aucun rôle" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Aucun rôle</SelectItem>
                      {roles.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs">Délai entre chaque ajout ({delaySec}s) — anti-ban</Label>
                  <Input
                    type="range" min={2} max={30} step={1}
                    value={delaySec}
                    onChange={(e) => setDelaySec(Number(e.target.value))}
                    className="mt-1"
                  />
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Plus le délai est élevé, moins le bot risque d'être rate-limit par Discord.
                  </p>
                </div>
              </CardContent>
            </Card>

            {mode === "selection" && preview && (
              <Card className="bg-card card-neon-border mb-4">
                <CardContent className="p-3">
                  <div className="flex items-center justify-between mb-2 text-xs">
                    <span className="font-semibold">Sélection ({selectedIds.size})</span>
                    <div className="flex gap-1">
                      <button className="text-primary hover:underline" onClick={() => setSelectedIds(new Set(absent.map((u) => u.id)))}>
                        Tous absents
                      </button>
                      <span className="text-muted-foreground">•</span>
                      <button className="text-muted-foreground hover:underline" onClick={() => setSelectedIds(new Set())}>
                        Aucun
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1 max-h-64 overflow-y-auto">
                    {preview.map((u) => (
                      <label key={u.id} className="flex items-center gap-2 p-1.5 rounded-sm hover:bg-secondary cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(u.id)}
                          onChange={(e) => {
                            const next = new Set(selectedIds);
                            if (e.target.checked) next.add(u.id); else next.delete(u.id);
                            setSelectedIds(next);
                          }}
                        />
                        {u.avatar && <img src={u.avatar} alt="" className="w-5 h-5 rounded-full" />}
                        <span className="flex-1 truncate">{u.discord_global_name || u.discord_username}</span>
                        {u.present
                          ? <span className="text-[9px] text-emerald-400">Présent</span>
                          : <span className="text-[9px] text-red-400">Absent</span>}
                      </label>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            <Button className="w-full gap-2" size="lg" onClick={handleCreate} disabled={creating || !preview || preview.length === 0}>
              <Play size={16} />
              {creating ? "Création…" : "Lancer le Pull In"}
            </Button>
          </>
        )}
      </div>
    );
  }

  // home
  return (
    <div className="px-4 py-6 pb-12 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="icon" onClick={onBack}><ArrowLeft size={20} /></Button>
        <UserPlus className="text-primary" size={22} />
        <h2 className="font-display text-lg font-bold neon-text flex-1 truncate">Pull In — {guildName}</h2>
        <Button variant="ghost" size="icon" onClick={loadJobs}><RefreshCw size={18} className={loadingJobs ? "animate-spin" : ""} /></Button>
      </div>

      <button onClick={() => setView("new")} className="w-full text-left mb-3">
        <Card className="bg-card card-neon-border hover:border-primary transition">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center">
              <Play className="text-primary" size={20} />
            </div>
            <div className="flex-1">
              <p className="font-semibold">Nouveau Pull In</p>
              <p className="text-xs text-muted-foreground">Réinjecter les utilisateurs vérifiés sur ce serveur</p>
            </div>
            <ChevronRight className="text-muted-foreground" size={18} />
          </CardContent>
        </Card>
      </button>

      <button onClick={() => setView("history")} className="w-full text-left mb-3">
        <Card className="bg-card card-neon-border hover:border-primary transition">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-accent/20 flex items-center justify-center">
              <History className="text-accent" size={20} />
            </div>
            <div className="flex-1">
              <p className="font-semibold">Historique ({jobs.length})</p>
              <p className="text-xs text-muted-foreground">Voir les opérations passées et reprendre les jobs en pause</p>
            </div>
            <ChevronRight className="text-muted-foreground" size={18} />
          </CardContent>
        </Card>
      </button>

      {/* Active jobs preview */}
      {jobs.filter((j) => j.status === "running" || j.status === "paused").slice(0, 3).map((j) => {
        const pct = j.total > 0 ? Math.round((j.processed / j.total) * 100) : 0;
        return (
          <Card key={j.id} className="bg-card card-neon-border mb-2 cursor-pointer hover:border-primary transition" onClick={() => openJob(j.id, j.status === "running")}>
            <CardContent className="p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold flex items-center gap-2">
                  <Clock size={12} className="text-primary" />
                  Job en cours
                </span>
                {statusBadge(j.status)}
              </div>
              <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                <div className="h-full bg-gradient-to-r from-primary to-accent" style={{ width: `${pct}%` }} />
              </div>
              <div className="text-[10px] text-muted-foreground">{j.processed} / {j.total} ({pct}%)</div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
};

export default AdminDiscordPullIn;
