import { useEffect } from "react";
import { useTheme } from "./ThemeProvider";
import { clearThemePreview, PREVIEW_PARAM } from "./preview";

/** Pastille « Aperçu : <thème> — Quitter », visible seulement en mode aperçu. */
export default function ThemePreviewBadge() {
  const { preview, available } = useTheme();
  useEffect(() => {
    if (!preview) return;
    const m = document.createElement("meta");
    m.name = "robots"; m.content = "noindex, nofollow";
    document.head.appendChild(m);
    return () => m.remove();
  }, [preview]);
  if (!preview) return null;
  const quit = () => {
    clearThemePreview();
    const u = new URL(window.location.href);
    u.searchParams.delete(PREVIEW_PARAM);
    window.location.replace(u.toString());
  };
  return (
    <div className="fixed left-1/2 -translate-x-1/2 z-[2000] flex items-center gap-2 rounded-full border border-primary/50 bg-card/95 px-3 py-1 text-[11px] text-foreground shadow-lg"
      style={{ top: "calc(var(--tg-inset-top, 0px) + 6px)" }}>
      <span>Aperçu : <b>{available[preview]?.name ?? preview}</b></span>
      <button type="button" onClick={quit} className="font-semibold text-primary">Quitter</button>
    </div>
  );
}
