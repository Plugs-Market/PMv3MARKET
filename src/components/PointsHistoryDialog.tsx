import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { History, Loader2, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type HistoryItem = {
  kind: "earn" | "spend";
  id: string;
  date: string;
  points: number;
  label: string;
  variant_label?: string | null;
  status?: string;
};

type Props = { open: boolean; onOpenChange: (v: boolean) => void };

export const PointsHistoryDialog = ({ open, onOpenChange }: Props) => {
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [limit, setLimit] = useState(50);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const visible = useMemo(() => history.slice(0, limit), [history, limit]);

  useEffect(() => {
    if (!open) return;
    setLimit(50);
    (async () => {
      setLoading(true);
      try {
        const token = localStorage.getItem("plugs_market_token");
        if (!token) { setHistory([]); return; }
        const { data, error } = await supabase.functions.invoke("gifts", {
          body: { action: "points_history", session_token: token },
        });
        if (error || !data?.success) throw new Error(data?.error || error?.message || "Erreur");
        setHistory((data.items || []) as HistoryItem[]);
      } catch (e: any) {
        toast.error(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) {
        setLimit((n) => (n < history.length ? n + 50 : n));
      }
    }, { root: el.parentElement, rootMargin: "120px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [open, history.length, visible.length]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-md max-h-[85vh] p-0 overflow-hidden flex flex-col gap-0">
        <DialogHeader className="p-4 pb-3 border-b border-border/60 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base"><History size={18} className="text-primary" />Historique des points</DialogTitle>
          <DialogDescription className="text-xs">Tous tes gains et dépenses de points.</DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto overscroll-contain p-3">
          {loading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>
          ) : history.length === 0 ? (
            <p className="text-center text-muted-foreground py-8 text-sm">Aucun mouvement de points pour l'instant.</p>
          ) : (
            <div className="space-y-2">
              {visible.map((h) => {
                const positive = h.points > 0;
                return (
                  <div key={`${h.kind}-${h.id}`} className="flex items-start gap-2 p-2.5 rounded-xl bg-card/60 border border-border/60 min-w-0">
                    <div className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${positive ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}`}>
                      {positive ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-foreground break-words leading-snug">
                        {h.kind === "earn" ? h.label : `Échange : ${h.label}`}
                        {h.variant_label ? ` — ${h.variant_label}` : ""}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {new Date(h.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                        {h.kind === "spend" && h.status ? ` · ${h.status}` : ""}
                      </p>
                    </div>
                    <p className={`shrink-0 text-[13px] font-bold whitespace-nowrap ${positive ? "text-emerald-400" : "text-rose-400"}`}>
                      {positive ? "+" : ""}{h.points.toLocaleString("fr-FR")} pts
                    </p>
                  </div>
                );
              })}
              <div ref={sentinelRef} className="h-6 flex items-center justify-center">
                {limit < history.length && <Loader2 size={16} className="animate-spin text-muted-foreground" />}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PointsHistoryDialog;
