import { useEffect, useState } from "react";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { supabase } from "@/integrations/supabase/client";

// Discord injects ?frame_id=... (and other params) when an Activity is
// launched inside the Discord client iframe. We detect that signal to know
// when to boot the Embedded App SDK. Outside Discord, this hook does nothing.

let bootStarted = false;
let sdkInstance: DiscordSDK | null = null;

export const isInDiscordActivity = () => {
  if (typeof window === "undefined") return false;
  const p = new URLSearchParams(window.location.search);
  return p.has("frame_id");
};

export function useDiscordActivity() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isInDiscordActivity() || bootStarted) {
      if (sdkInstance) setReady(true);
      return;
    }
    bootStarted = true;
    (async () => {
      try {
        const { data, error: fnErr } = await supabase.functions.invoke("discord-activity-config", { body: {} });
        if (fnErr) throw fnErr;
        const clientId = (data as any)?.client_id;
        if (!clientId) throw new Error("Discord application_id non configuré dans l'admin");
        sdkInstance = new DiscordSDK(clientId);
        await sdkInstance.ready();
        // Surface a small CSS class so the app can adapt (hide outer chrome, etc.)
        document.documentElement.classList.add("in-discord-activity");
        setReady(true);
      } catch (e: any) {
        console.error("[DiscordActivity] init failed", e);
        setError(e?.message || "init_failed");
        bootStarted = false;
      }
    })();
  }, []);

  return { ready, error, sdk: sdkInstance, isActivity: isInDiscordActivity() };
}
