import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "@/lib/router-compat";
import { supabase } from "@/integrations/supabase/client";
import { getNavIcon, normalizeNavItems, type NavItem } from "@/lib/navIcons";
import { safePageUrl } from "@/lib/pageLinks";

interface Props {
  menuId?: string;
  /** Rendu inline (aperçu admin) au lieu de la barre fixe en bas de page */
  preview?: boolean;
}

const PageNavBar = ({ menuId, preview }: Props) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [items, setItems] = useState<NavItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (!menuId) { setItems([]); return; }
    (async () => {
      try {
        const { data } = await supabase.functions.invoke("admin-pages", {
          body: { action: "get_nav_menu_public", id: menuId },
        });
        if (cancelled || !data?.success || !data.menu) return;
        setItems(normalizeNavItems(data.menu.items));
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [menuId]);

  if (!items.length) {
    return preview ? (
      <p className="text-[11px] text-muted-foreground text-center py-2">
        {menuId ? "Chargement du menu…" : "Sélectionnez un menu de navigation."}
      </p>
    ) : null;
  }

  const handleClick = (item: NavItem) => {
    if (preview) return;
    // SECURITY: n'ouvre que des URLs sûres (bloque javascript:, data:, …)
    const safe = safePageUrl(item.target);
    if (item.kind === "url") {
      if (/^https?:\/\//i.test(safe)) window.open(safe, "_blank", "noopener,noreferrer");
      return;
    }
    if (item.kind === "route") { navigate(safe.startsWith("/") ? safe : "/"); return; }
    navigate(`/?tab=${encodeURIComponent(item.target)}`);
  };

  const isItemActive = (item: NavItem) =>
    item.kind === "route" && location.pathname === item.target;

  const content = (
    <div className="max-w-xs mx-auto rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow p-0.5">
      <div className="flex items-stretch h-11 overflow-hidden rounded-full">
        {items.map((item, index) => {
          const Icon = getNavIcon(item.icon);
          const isActive = isItemActive(item);
          const isFirst = index === 0;
          const isLast = index === items.length - 1;
          return (
            <button
              key={item.id}
              aria-label={item.label}
              onClick={() => handleClick(item)}
              className={`relative flex-1 flex items-center justify-center transition-[color,transform] duration-300 ease-out active:scale-95 ${
                isFirst ? "rounded-l-full" : isLast ? "rounded-r-full" : "rounded-none"
              } ${
                isActive ? "bg-primary/20 text-primary" : "text-muted-foreground hover:bg-primary/10 hover:text-foreground"
              }`}
            >
              <Icon size={20} />
            </button>
          );
        })}
      </div>
    </div>
  );

  if (preview) return <div className="py-2">{content}</div>;

  return <nav className="fixed bottom-6 left-4 right-4 z-50">{content}</nav>;
};

export default PageNavBar;
