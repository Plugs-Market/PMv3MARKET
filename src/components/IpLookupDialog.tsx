import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Globe, MapPin, Building2, Clock, Loader2, AlertTriangle, Flag, Network, Shield } from "lucide-react";

interface Props {
  ip: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

interface LookupData {
  ip: string;
  success: boolean;
  message?: string;
  type?: string;
  continent?: string;
  country?: string;
  country_code?: string;
  region?: string;
  city?: string;
  postal?: string;
  latitude?: number;
  longitude?: number;
  flag?: { emoji?: string; img?: string };
  connection?: { asn?: number; org?: string; isp?: string; domain?: string };
  timezone?: { id?: string; utc?: string; current_time?: string };
}

export default function IpLookupDialog({ ip, open, onOpenChange }: Props) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<LookupData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !ip) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    supabase.functions.invoke('ip-lookup', { method: 'GET' as any, body: undefined as any })
      // fallback to direct URL since invoke doesn't support query params cleanly
      .then(() => {})
      .catch(() => {});
    fetch(`https://${import.meta.env.VITE_SUPABASE_PROJECT_ID}.supabase.co/functions/v1/ip-lookup?ip=${encodeURIComponent(ip)}`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
    })
      .then((r) => r.json())
      .then((j: LookupData) => {
        if (cancelled) return;
        if (j.success === false) setError(j.message || "Lookup impossible");
        else setData(j);
      })
      .catch((e) => !cancelled && setError(e.message || "Erreur réseau"))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [open, ip]);

  const Row = ({ icon: Icon, label, value }: { icon: any; label: string; value?: React.ReactNode }) => (
    <div className="flex items-start gap-3 py-2 border-b border-border/50 last:border-0">
      <Icon size={14} className="text-primary mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
        <div className="text-sm text-foreground font-mono break-words">{value || "—"}</div>
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Globe size={18} className="text-primary" />
            Lookup IP
            <span className="font-mono text-sm text-muted-foreground ml-1">{ip}</span>
          </DialogTitle>
        </DialogHeader>

        {loading && (
          <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
            <Loader2 size={18} className="animate-spin" /> Analyse en cours…
          </div>
        )}

        {error && !loading && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
            <AlertTriangle size={16} /> {error}
          </div>
        )}

        {data && !loading && (
          <div className="space-y-1">
            <Row icon={Flag} label="Pays" value={
              <span className="flex items-center gap-2">
                {data.flag?.emoji && <span className="text-lg">{data.flag.emoji}</span>}
                {data.country} {data.country_code && <span className="text-muted-foreground">({data.country_code})</span>}
              </span>
            } />
            <Row icon={MapPin} label="Ville / Région" value={[data.city, data.region, data.postal].filter(Boolean).join(", ")} />
            <Row icon={Globe} label="Continent" value={data.continent} />
            <Row icon={MapPin} label="Coordonnées" value={data.latitude && data.longitude ? `${data.latitude}, ${data.longitude}` : "—"} />
            <Row icon={Building2} label="ISP" value={data.connection?.isp} />
            <Row icon={Network} label="Organisation" value={data.connection?.org} />
            <Row icon={Shield} label="ASN" value={data.connection?.asn ? `AS${data.connection.asn}` : "—"} />
            <Row icon={Globe} label="Domaine" value={data.connection?.domain} />
            <Row icon={Shield} label="Type" value={data.type?.toUpperCase()} />
            <Row icon={Clock} label="Fuseau horaire" value={data.timezone?.id ? `${data.timezone.id} (${data.timezone.utc})` : "—"} />
            <Row icon={Clock} label="Heure locale" value={data.timezone?.current_time} />
            {data.latitude && data.longitude && (
              <a
                href={`https://www.google.com/maps?q=${data.latitude},${data.longitude}`}
                target="_blank" rel="noreferrer"
                className="block mt-3 text-center text-xs text-primary hover:underline"
              >
                Voir sur Google Maps →
              </a>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
