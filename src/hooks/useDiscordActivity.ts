import { useEffect, useState } from "react";
import type { DiscordSDK } from "@discord/embedded-app-sdk";
import { isInDiscordActivity } from "@/lib/discordProxy";
import { discordActivityConfigInvoke } from "@/lib/discord/discord-admin-client";

// Discord injects ?frame_id=... (and other params) when an Activity is
// launched inside the Discord client iframe. The shared detector also avoids
// false positives in Lovable mobile/preview webviews.

let bootStarted = false;
let sdkInstance: DiscordSDK | null = null;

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
        const { data, error: fnErr } = await discordActivityConfigInvoke();
        if (fnErr) throw fnErr;
        const clientId = (data as any)?.client_id;
        if (!clientId) throw new Error("Discord application_id non configuré dans l'admin");
        const { DiscordSDK } = await import("@discord/embedded-app-sdk");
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
