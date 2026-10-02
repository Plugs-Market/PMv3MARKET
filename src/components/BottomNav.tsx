import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "@/lib/router-compat";
import { useChatMentions } from "@/hooks/useChatMentions";
import { fetchActiveNavMenu } from "@/lib/pages/pages-public.functions";
import { getNavIcon, normalizeNavItems, DEFAULT_NAV_ITEMS, type NavItem } from "@/lib/navIcons";

type Tab = "menu" | "reviews" | "faq" | "contact" | "chat";

interface BottomNavProps {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
}

const CACHE_KEY = "pm_nav_menu_items";

const BottomNav = ({ activeTab, onTabChange }: BottomNavProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const mentionCount = useChatMentions();

  // Le menu en cache est appliqué après hydratation (le serveur rend le menu par défaut).
  const [items, setItems] = useState<NavItem[]>(DEFAULT_NAV_ITEMS);

  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed = normalizeNavItems(JSON.parse(cached));
        if (parsed.length) setItems(parsed);
      }
    } catch { /* ignore */ }
  }, []);


  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchActiveNavMenu();
        if (cancelled || !data?.success || !data.menu) return;
        const next = normalizeNavItems(data.menu.items);
        if (next.length) {
          setItems(next);
          try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
        }
      } catch { /* garde le menu par défaut */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const isItemActive = (item: NavItem) => {
    if (item.kind === "tab") return activeTab === item.target && location.pathname !== "/chat";
    if (item.kind === "route") return location.pathname === item.target;
    return false;
  };

  const handleClick = (item: NavItem) => {
    if (item.kind === "url") {
      window.open(item.target, "_blank", "noopener,noreferrer");
      return;
    }
    if (item.kind === "route") {
      navigate(item.target || "/");
      return;
    }
    if (item.target === "reviews") {
      navigate("/avis");
      return;
    }
    if (location.pathname !== "/" && location.pathname !== "/index") {
      navigate(item.target === "reviews" ? "/avis" : `/?tab=${item.target}`);
      return;
    }
    onTabChange(item.target as Tab);
  };

  return (
    <nav className="fixed bottom-6 left-4 right-4 z-50">
      <div className="max-w-xs mx-auto rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow p-0.5">
        <div className="flex items-stretch h-11 overflow-hidden rounded-full">
          {items.map((item, index) => {
            const Icon = getNavIcon(item.icon);
            const isChat = item.kind === "route" && item.target === "/chat";
            const showBadge = isChat && mentionCount > 0;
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
                {showBadge && (
                  <span
                    className="absolute top-1 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center shadow-lg ring-2 ring-card"
                    aria-label={`${mentionCount} nouveau${mentionCount > 1 ? "x" : ""} message${mentionCount > 1 ? "s" : ""}`}
                  >
                    {mentionCount > 99 ? "99+" : mentionCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};

export default BottomNav;
