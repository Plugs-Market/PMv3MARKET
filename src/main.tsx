import { installDiscordProxyShim } from "./lib/discordProxy";
// CRITICAL: must run before any import that uses fetch/WebSocket to Supabase.
installDiscordProxyShim();

import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./styles/global-overrides.css";
import { runCacheInvalidationIfNeeded } from "./lib/cacheInvalidation";
import { preloadShopData } from "./hooks/useShopData";

// Purge automatique du cache local si une nouvelle version a ete publiee.
runCacheInvalidationIfNeeded();

// Content protection: disable right-click, drag, keyboard shortcuts
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("dragstart", (e) => e.preventDefault());
document.addEventListener("keydown", (e) => {
  // Block Ctrl+S, Ctrl+U, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, F12
  if (
    (e.ctrlKey && (e.key === "s" || e.key === "u" || e.key === "S" || e.key === "U")) ||
    (e.ctrlKey && e.shiftKey && ["I", "i", "J", "j", "C", "c"].includes(e.key)) ||
    e.key === "F12"
  ) {
    e.preventDefault();
  }
});

const rootElement = document.getElementById("root");

const boot = async () => {
  await preloadShopData();
  if (!rootElement) return;
  createRoot(rootElement).render(<App />);
};

void boot();
