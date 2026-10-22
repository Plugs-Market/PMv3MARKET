import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

/** Écoute le signal en direct uniquement quand la page est visible. */
export function useSupportLive(topic: string, onPing: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const start = () => {
      if (channel) return;
      channel = supabase.channel(topic).on("broadcast", { event: "ping" }, () => onPing()).subscribe((s) => {
        if (s === "SUBSCRIBED") onPing();
      });
    };
    const stop = () => { if (channel) { supabase.removeChannel(channel); channel = null; } };
    const onVis = () => (document.visibilityState === "visible" ? start() : stop());
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic, enabled]);
}
