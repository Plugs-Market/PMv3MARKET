/**
 * Bootstrap client — reprend les effets de bord de l'ancien src/main.tsx.
 * Doit être importé AVANT tout module qui parle à Supabase (shim proxy Discord).
 */
import { installDiscordProxyShim } from "./discordProxy";

if (typeof window !== "undefined") {
  installDiscordProxyShim();

  void (async () => {
    const { runCacheInvalidationIfNeeded } = await import("./cacheInvalidation");
    runCacheInvalidationIfNeeded();
    const { preloadShopData } = await import("@/hooks/useShopData");
    void preloadShopData();
  })();

  // Content protection: disable right-click, drag, keyboard shortcuts
  document.addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("dragstart", (e) => e.preventDefault());
  document.addEventListener("keydown", (e) => {
    if (
      (e.ctrlKey && (e.key === "s" || e.key === "u" || e.key === "S" || e.key === "U")) ||
      (e.ctrlKey && e.shiftKey && ["I", "i", "J", "j", "C", "c"].includes(e.key)) ||
      e.key === "F12"
    ) {
      e.preventDefault();
    }
  });
}

export {};
