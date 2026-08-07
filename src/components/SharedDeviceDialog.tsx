import { useEffect, useState } from "react";
import { adminUsersInvoke } from "@/lib/users/users-admin-client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Users, Loader2, AlertTriangle, Globe, Monitor, Clock, Send, User as UserIcon, Eye, Repeat, Copy, MessageSquare } from "lucide-react";
import { parseUserAgent } from "@/lib/userAgent";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const copyText = (text: string, label: string) => (e: React.MouseEvent) => {
  e.stopPropagation();
  navigator.clipboard.writeText(text).then(
    () => toast.success(`${label} copié`),
    () => toast.error("Impossible de copier")
  );
};
const CopyBtn = ({ text, label }: { text: string; label: string }) => (
  <button
    type="button"
    onClick={copyText(text, label)}
    className="inline-flex items-center justify-center h-5 w-5 rounded-sm hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors shrink-0"
    title={`Copier ${label.toLowerCase()}`}
    aria-label={`Copier ${label.toLowerCase()}`}
  >
    <Copy size={11} />
  </button>
);

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  lookup: { kind: "uid" | "fp" | "device"; value: string } | null;
}


interface SubjectRow {
  kind: "user" | "telegram" | "visitor" | "discord";
  user_id: string | null;
  telegram_chat_id: number | null;
  discord_id?: string | null;
  subject_key: string;
  display_label: string;
  last_seen_at: string;
  sessions: number;
  views: number;
  last_ip: string | null;
  last_user_agent: string | null;
}

interface IpRow { ip: string; sessions: number; views: number; last_seen_at: string }
interface DeviceRow { ua: string; label: string; sessions: number; views: number; last_seen_at: string }

export default function SharedDeviceDialog({ open, onOpenChange, lookup }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [ips, setIps] = useState<IpRow[]>([]);
  const [devices, setDevices] = useState<DeviceRow[]>([]);

  useEffect(() => {
    if (!open || !lookup) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSubjects([]);
    setIps([]);
    setDevices([]);
    (async () => {
      try {
        const sessionToken = localStorage.getItem("plugs_market_token");
        const body: any = { action: "lookup_device", session_token: sessionToken };
        if (lookup.kind === "uid") body.visitor_uid = lookup.value;
        else if (lookup.kind === "device") body.device_hash = lookup.value;
        else body.fp_combined_hash = lookup.value;

        const { data, error: fnErr } = await adminUsersInvoke({ body });
        if (cancelled) return;
        if (fnErr) throw fnErr;
        if (!data?.success) throw new Error(data?.error || "Erreur");
        setSubjects((data.subjects || []).filter((s: SubjectRow) => s.kind !== "visitor"));
        setIps(data.ips || []);
        // Dédupliquer les appareils par label (type) pour ne garder que les types différents
        const rawDevices: DeviceRow[] = data.devices || [];
        const byType = new Map<string, DeviceRow>();
        for (const d of rawDevices) {
          const lbl = parseUserAgent(d.ua)?.label || d.ua || "—";
          const ex = byType.get(lbl);
          if (!ex) byType.set(lbl, { ...d, label: lbl });
          else {
            ex.sessions += d.sessions;
            ex.views += d.views;
            if (new Date(d.last_seen_at) > new Date(ex.last_seen_at)) ex.last_seen_at = d.last_seen_at;
          }
        }
        setDevices(Array.from(byType.values()).sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime()));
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
                {lookup.kind === "uid" ? "UID" : lookup.kind === "device" ? "DEV" : "FP"} · {lookup.value.slice(0, 10)}…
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

        {!loading && !error && (
          <Tabs defaultValue="comptes" className="w-full">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="comptes" className="text-xs gap-1">
                <UserIcon size={12} /> Comptes
                <span className="text-[9px] text-muted-foreground">({subjects.length})</span>
              </TabsTrigger>
              <TabsTrigger value="ips" className="text-xs gap-1">
                <Globe size={12} /> IPs
                <span className="text-[9px] text-muted-foreground">({ips.length})</span>
              </TabsTrigger>
              <TabsTrigger value="devices" className="text-xs gap-1">
                <Monitor size={12} /> Appareils
                <span className="text-[9px] text-muted-foreground">({devices.length})</span>
              </TabsTrigger>
            </TabsList>

            {/* === Comptes === */}
            <TabsContent value="comptes" className="mt-3">
              {subjects.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  Aucun compte associé.
                </div>
              ) : (
                <div className="space-y-2">
                  {subjects.map((s, i) => {
                    const ua = parseUserAgent(s.last_user_agent);
                    const Icon = s.kind === "user" ? UserIcon : s.kind === "telegram" ? Send : s.kind === "discord" ? MessageSquare : Eye;
                    const tag =
                      s.kind === "user" ? "Compte site" :
                      s.kind === "telegram" ? "Telegram" :
                      s.kind === "discord" ? "Discord" : "Visiteur";
                    const tagCls =
                      s.kind === "user" ? "bg-primary/15 text-primary border-primary/30" :
                      s.kind === "telegram" ? "bg-sky-500/15 text-sky-400 border-sky-500/30" :
                      s.kind === "discord" ? "bg-indigo-500/15 text-indigo-300 border-indigo-500/30" :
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
                            <span className="font-mono text-xs text-foreground/80 truncate">{s.last_ip}</span>
                            <CopyBtn text={s.last_ip} label="IP" />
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
            </TabsContent>

            {/* === IPs === */}
            <TabsContent value="ips" className="mt-3">
              {ips.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  Aucune adresse IP enregistrée.
                </div>
              ) : (
                <div className="space-y-2">
                  {ips.map((ip, i) => (
                    <div key={i} className="p-3 rounded-lg bg-secondary/30 border border-border/50 space-y-1">
                      <div className="flex items-center gap-2">
                        <Globe size={13} className="text-primary shrink-0" />
                        <span className="font-mono text-sm text-foreground break-all flex-1 min-w-0">{ip.ip}</span>
                        <CopyBtn text={ip.ip} label="IP" />
                      </div>
                      <div className="flex items-center gap-3 pl-[20px] text-[10px] text-muted-foreground flex-wrap">
                        <span className="flex items-center gap-1"><Clock size={10} /> {fmt(ip.last_seen_at)}</span>
                        <span className="flex items-center gap-1"><Repeat size={10} /> {ip.sessions} session{ip.sessions > 1 ? "s" : ""}</span>
                        <span>{ip.views} vue{ip.views > 1 ? "s" : ""}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* === Appareils (types différents) === */}
            <TabsContent value="devices" className="mt-3">
              {devices.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  Aucun appareil enregistré.
                </div>
              ) : (
                <div className="space-y-2">
                  {devices.map((d, i) => (
                    <div key={i} className="p-3 rounded-lg bg-secondary/30 border border-border/50 space-y-1">
                      <div className="flex items-center gap-2">
                        <Monitor size={13} className="text-primary shrink-0" />
                        <span className="text-sm text-foreground truncate flex-1 min-w-0" title={d.ua}>{d.label}</span>
                        <CopyBtn text={d.ua} label="Appareil" />
                      </div>
                      <div className="flex items-center gap-3 pl-[20px] text-[10px] text-muted-foreground flex-wrap">
                        <span className="flex items-center gap-1"><Clock size={10} /> {fmt(d.last_seen_at)}</span>
                        <span className="flex items-center gap-1"><Repeat size={10} /> {d.sessions} session{d.sessions > 1 ? "s" : ""}</span>
                        <span>{d.views} vue{d.views > 1 ? "s" : ""}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}
