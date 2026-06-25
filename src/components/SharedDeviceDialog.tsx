import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Users, Loader2, AlertTriangle, Globe, Monitor, Clock, Send, User as UserIcon, Eye } from "lucide-react";
import { parseUserAgent } from "@/lib/userAgent";
import { supabase } from "@/integrations/supabase/client";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  lookup: { kind: "uid" | "fp"; value: string } | null;
}

interface SubjectRow {
  kind: "user" | "telegram" | "visitor";
  user_id: string | null;
  telegram_chat_id: number | null;
  subject_key: string;
  display_label: string;
  last_seen_at: string;
  sessions: number;
  views: number;
  last_ip: string | null;
  last_user_agent: string | null;
}

export default function SharedDeviceDialog({ open, onOpenChange, lookup }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);

  useEffect(() => {
    if (!open || !lookup) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSubjects([]);
    (async () => {
      try {
        const sessionToken = localStorage.getItem("plugs_market_token");
        const body: any = { action: "lookup_device", session_token: sessionToken };
        if (lookup.kind === "uid") body.visitor_uid = lookup.value;
        else body.fp_combined_hash = lookup.value;
        const { data, error: fnErr } = await supabase.functions.invoke("admin-users", { body });
        if (cancelled) return;
        if (fnErr) throw fnErr;
        if (!data?.success) throw new Error(data?.error || "Erreur");
        setSubjects(data.subjects || []);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || "Erreur de chargement");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, lookup]);

  const fmt = (d: string) => new Date(d).toLocaleString("fr-FR");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users size={18} className="text-primary" />
            Appareil partagé
            {lookup && (
              <span className="text-[10px] font-mono text-muted-foreground ml-1 truncate">
                {lookup.kind === "uid" ? "UID" : "FP"} · {lookup.value.slice(0, 10)}…
              </span>
            )}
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

        {!loading && !error && subjects.length === 0 && (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Aucun utilisateur n'a partagé cet appareil.
          </div>
        )}

        {!loading && !error && subjects.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] text-muted-foreground">
              {subjects.length} sujet{subjects.length > 1 ? "s" : ""} distinct{subjects.length > 1 ? "s" : ""} sur cet appareil
            </div>
            {subjects.map((s, i) => {
              const ua = parseUserAgent(s.last_user_agent);
              const Icon = s.kind === "user" ? UserIcon : s.kind === "telegram" ? Send : Eye;
              const tag =
                s.kind === "user" ? "Compte site" :
                s.kind === "telegram" ? "Telegram" : "Visiteur";
              const tagCls =
                s.kind === "user" ? "bg-primary/15 text-primary border-primary/30" :
                s.kind === "telegram" ? "bg-sky-500/15 text-sky-400 border-sky-500/30" :
                "bg-muted/20 text-muted-foreground border-border";
              return (
                <div key={i} className="p-3 rounded-lg bg-secondary/30 border border-border/50 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <Icon size={14} className="text-primary shrink-0" />
                    <span className="font-semibold text-sm text-foreground truncate">{s.display_label}</span>
                    <span className={`ml-auto text-[9px] px-1.5 py-0.5 rounded-full border ${tagCls}`}>
                      {tag}
                    </span>
                  </div>
                  {s.last_ip && (
                    <div className="flex items-center gap-2 pl-[20px]">
                      <Globe size={11} className="text-muted-foreground shrink-0" />
                      <span className="font-mono text-xs text-foreground/80">{s.last_ip}</span>
                    </div>
                  )}
                  {ua && (
                    <div className="flex items-center gap-2 pl-[20px]">
                      <Monitor size={11} className="text-muted-foreground shrink-0" />
                      <span className="text-xs text-foreground/80 truncate">{ua.label}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-3 pl-[20px] text-[10px] text-muted-foreground flex-wrap">
                    <span className="flex items-center gap-1"><Clock size={10} /> {fmt(s.last_seen_at)}</span>
                    <span>{s.sessions} session{s.sessions > 1 ? "s" : ""} · {s.views} vue{s.views > 1 ? "s" : ""}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
