import { useEffect, useState } from "react";
import { adminUsersInvoke } from "@/lib/users/users-admin-client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Globe, Monitor, Clock, Loader2, AlertTriangle, History, Repeat, Fingerprint, Cookie, Copy, Users } from "lucide-react";
import { parseUserAgent } from "@/lib/userAgent";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import SharedDeviceDialog from "@/components/SharedDeviceDialog";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  targetUserId?: string | null;
  targetChatId?: number | null;
  targetSubjectKey?: string | null;
  title?: string;
  onIpClick?: (ip: string) => void;
  hideSensitive?: boolean;
}

interface SessionRow {
  id: string;
  ip: string | null;
  user_agent: string | null;
  first_seen_at: string;
  last_seen_at: string;
  seen_count: number;
  visitor_uid?: string | null;
  fp_canvas_hash?: string | null;
  fp_webgl_hash?: string | null;
  fp_audio_hash?: string | null;
  fp_combined_hash?: string | null;
  shared_uid_count?: number | null;
  shared_fp_count?: number | null;
  device_hash?: string | null;
  shared_device_count?: number | null;
}


const maskIp = (ip: string) => ip.replace(/[0-9a-fA-F]/g, "•");

export default function UserSessionsDialog({ open, onOpenChange, targetUserId, targetChatId, targetSubjectKey, title, onIpClick, hideSensitive }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [deviceLookup, setDeviceLookup] = useState<{ kind: "uid" | "fp" | "device"; value: string } | null>(null);

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copié`);
    } catch {
      toast.error("Impossible de copier");
    }
  };


  useEffect(() => {
    if (!open) return;
    if (!targetUserId && !targetChatId && !targetSubjectKey) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSessions([]);
    (async () => {
      try {
        const sessionToken = localStorage.getItem("plugs_market_token");
        const { data, error: fnErr } = await adminUsersInvoke({
          body: {
            action: "list_sessions",
            session_token: sessionToken,
            target_user_id: targetUserId || undefined,
            target_chat_id: targetChatId || undefined,
            target_subject_key: targetSubjectKey || undefined,
          },
        });
        if (cancelled) return;
        if (fnErr) throw fnErr;
        if (!data?.success) throw new Error(data?.error || "Erreur");
        setSessions(data.sessions || []);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || "Erreur de chargement");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, targetUserId, targetChatId, targetSubjectKey]);

  const fmt = (d: string) => new Date(d).toLocaleString("fr-FR");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History size={18} className="text-primary" />
            Toutes les sessions
            {title && <span className="text-sm text-muted-foreground ml-1 truncate">— {title}</span>}
          </DialogTitle>
        </DialogHeader>

        {loading && (
          <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
            <Loader2 size={18} className="animate-spin" /> Chargement…
          </div>
        )}

        {error && !loading && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
            <AlertTriangle size={16} /> {error}
          </div>
        )}

        {!loading && !error && sessions.length === 0 && (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Aucune session enregistrée.
          </div>
        )}

        {!loading && !error && sessions.length > 0 && (() => {
          // Compute device-sharing counts to flag matching sessions.
          // Préfère device_hash (fp + UA) qui distingue vraiment les appareils.
          const fpCounts = new Map<string, number>();
          const uidCounts = new Map<string, number>();
          const devCounts = new Map<string, number>();
          for (const s of sessions) {
            if (s.fp_combined_hash) fpCounts.set(s.fp_combined_hash, (fpCounts.get(s.fp_combined_hash) || 0) + 1);
            if (s.visitor_uid) uidCounts.set(s.visitor_uid, (uidCounts.get(s.visitor_uid) || 0) + 1);
            if (s.device_hash) devCounts.set(s.device_hash, (devCounts.get(s.device_hash) || 0) + 1);
          }
          return (
          <div className="space-y-2">
            <div className="text-[11px] text-muted-foreground">{sessions.length} session{sessions.length > 1 ? "s" : ""}</div>
            {sessions.map((s) => {
              const ua = parseUserAgent(s.user_agent);
              const sameDevice =
                (s.device_hash && (devCounts.get(s.device_hash) || 0) > 1) ||
                (s.visitor_uid && (uidCounts.get(s.visitor_uid) || 0) > 1);

              return (
                <div key={s.id} className="p-3 rounded-lg bg-secondary/30 border border-border/50 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <Globe size={13} className="text-primary shrink-0" />
                    {s.ip ? (
                      <button
                        type="button"
                        onClick={() => s.ip && onIpClick?.(s.ip)}
                        className="font-mono text-sm text-foreground hover:text-primary hover:underline transition-colors break-all text-left"
                      >
                        {hideSensitive ? maskIp(s.ip) : s.ip}
                      </button>
                    ) : (
                      <span className="font-mono text-sm text-muted-foreground">—</span>
                    )}
                    {sameDevice && (
                      <span className="ml-auto text-[9px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30">
                        Même appareil
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pl-[20px]">
                    <Monitor size={11} className="text-muted-foreground shrink-0" />
                    <span className="text-xs text-foreground/80 truncate" title={hideSensitive ? "" : (s.user_agent || "")}>
                      {hideSensitive ? "••••" : (ua?.label || s.user_agent || "—")}
                    </span>
                  </div>
                  {!hideSensitive && (s.visitor_uid || s.fp_combined_hash) && (
                    <div className="flex flex-col gap-1 pl-[20px] text-[10px] text-muted-foreground font-mono">
                      {s.visitor_uid && (
                        <div className="flex items-center gap-1.5">
                          <Cookie size={10} className="shrink-0" />
                          <span title={s.visitor_uid} className="truncate">
                            {s.visitor_uid.slice(0, 8)}…{s.visitor_uid.slice(-4)}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(s.visitor_uid!, "UID")}
                            className="p-0.5 rounded-sm hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors"
                            title="Copier l'UID"
                          >
                            <Copy size={10} />
                          </button>
                          {(s.shared_uid_count ?? 0) > 1 && (
                            <button
                              type="button"
                              onClick={() => setDeviceLookup({ kind: "uid", value: s.visitor_uid! })}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[9px] font-bold hover:bg-amber-500/25 transition-colors"
                              title="Voir les sujets partageant cet UID"
                            >
                              <Users size={9} /> {s.shared_uid_count}
                            </button>
                          )}
                        </div>
                      )}
                      {s.fp_combined_hash && (
                        <div className="flex items-center gap-1.5">
                          <Fingerprint size={10} className="shrink-0" />
                          <span title={s.fp_combined_hash} className="truncate">
                            {s.fp_combined_hash.slice(0, 12)}…
                          </span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(s.fp_combined_hash!, "Fingerprint")}
                            className="p-0.5 rounded-sm hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors"
                            title="Copier le fingerprint"
                          >
                            <Copy size={10} />
                          </button>
                          {((s.shared_device_count ?? 0) > 1 || (s.shared_fp_count ?? 0) > 1) && (
                            <button
                              type="button"
                              onClick={() => setDeviceLookup(
                                s.device_hash
                                  ? { kind: "device", value: s.device_hash }
                                  : { kind: "fp", value: s.fp_combined_hash! }
                              )}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[9px] font-bold hover:bg-amber-500/25 transition-colors"
                              title="Voir les comptes partageant cet appareil"
                            >
                              <Users size={9} /> {s.shared_device_count || s.shared_fp_count}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-3 pl-[20px] text-[10px] text-muted-foreground flex-wrap">
                    <span className="flex items-center gap-1"><Clock size={10} /> Dernière : {fmt(s.last_seen_at)}</span>
                    <span className="flex items-center gap-1"><Repeat size={10} /> {s.seen_count}×</span>
                  </div>
                  <div className="pl-[20px] text-[10px] text-muted-foreground">
                    Première : {fmt(s.first_seen_at)}
                  </div>
                </div>
              );
            })}
          </div>
          );
        })()}
      </DialogContent>
      <SharedDeviceDialog
        open={!!deviceLookup}
        onOpenChange={(v) => { if (!v) setDeviceLookup(null); }}
        lookup={deviceLookup}
      />
    </Dialog>
  );
}
