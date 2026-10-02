import { useEffect } from "react";
import { useTheme } from "@/themes/ThemeProvider";
import "./pages/chat-shapes.css";

/** Applique le style Bulles au tchat groupe (et à ses fenêtres) quand le thème Bulles est actif. */
export function useChatBubbles() {
  const { theme } = useTheme();
  const on = theme === "bubbles";
  useEffect(() => {
    if (!on) return;
    const b = document.body.classList;
    b.add("theme-bubbles", "hs-chat-body");
    return () => b.remove("theme-bubbles", "hs-chat-body");
  }, [on]);
}
