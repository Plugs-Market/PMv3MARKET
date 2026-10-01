import { isBubblesPreviewPath } from "../preview";
import { scrollToPageTop } from "@/lib/scroll";
import { useEffect, useRef, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { useNavigate, useLocation } from "@/lib/router-compat";
import { useChatMentions } from "@/hooks/useChatMentions";
import { fetchActiveNavMenu } from "@/lib/pages/pages-public.functions";
import { getNavIcon, normalizeNavItems, DEFAULT_NAV_ITEMS, type NavItem } from "@/lib/navIcons";

const CACHE_KEY = "pm_nav_menu_items";
const R = 18;

/** Progression du défilement écrite directement en variable CSS (aucun rendu React, aucun palier). */
function useScrollProgress(ref: { current: HTMLElement | null }) {
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, (window.scrollY || 0) / max)) : 0;
      ref.current?.style.setProperty("--hs-scroll", p.toFixed(4));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, [ref]);
}

/** Barre de menu « formes CSS » : mêmes liens que le menu du panel, forme biseautée. */
export default function ShapesNav(_props: { v2?: boolean } = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const mentionCount = useChatMentions();
  const navRef = useRef<HTMLElement | null>(null);
  useScrollProgress(navRef);
  const [items, setItems] = useState<NavItem[]>(DEFAULT_NAV_ITEMS);

  // Les fenêtres s'affichent hors de la page : on signale le thème Bulles sur body.
  useEffect(() => {
    document.body.classList.add("theme-bubbles");
    return () => document.body.classList.remove("theme-bubbles");
  }, []);

  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed = normalizeNavItems(JSON.parse(cached));
        if (parsed.length) setItems(parsed);
      }
    } catch { /* ignore */ }
    let cancelled = false;
    fetchActiveNavMenu()
      .then((data) => {
        if (cancelled || !data?.success || !data.menu) return;
        const next = normalizeNavItems(data.menu.items);
        if (next.length) setItems(next);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const path = location.pathname;
  const tab = new URLSearchParams(location.search.replace(/^\?+/, "")).get("tab");
  // Mode aperçu (/accueil-v2, /avis-v2) : la navigation reste dans le thème Bulles.
  const preview = isBubblesPreviewPath(path);
  const atHome = path === "/" || path === "/index" || preview;
  const isActive = (item: NavItem) => {
    if (item.kind === "route") {
      if (item.target?.startsWith("/blog")) return path.startsWith("/blog");
      if (item.target?.startsWith("/infos")) return path.startsWith("/infos");
      return path === item.target;
    }
    if (item.kind !== "tab") return false;
    if (preview) {
      if (item.target === "menu") return path !== "/avis-v2" && !path.startsWith("/blog") && !path.startsWith("/infos") && path !== "/profil-v2" && path !== "/loteries-v2" && path !== "/lotteries" && path !== "/gifts-v2" && path !== "/gifts" && path !== "/rocket" && path !== "/rocket-v2";
      if (item.target === "contact") return ["/profil-v2", "/loteries-v2", "/lotteries", "/gifts-v2", "/gifts", "/rocket", "/rocket-v2"].includes(path);
      return item.target === "reviews" && path === "/avis-v2";
    }
    if (item.target === "menu") return (atHome && !tab) || path === "/cart" || path.startsWith("/product/");
    return atHome && tab === item.target;
  };

  const go = (item: NavItem) => {
    if (item.kind !== "url" && isActive(item) && (window.scrollY || 0) > 8) return void scrollToPageTop();
    if (item.kind === "url") return void window.open(item.target, "_blank", "noopener,noreferrer");
    if (item.kind === "route") {
      const t = item.target || "/";
      if (preview && t.startsWith("/blog")) return navigate(t.replace(/^\/blog/, "/blog-v2"));
      if (preview && t.startsWith("/infos")) return navigate("/infos-v2");
      return navigate(t);
    }
    if (preview && item.target === "menu") {
      if (path === "/accueil-v2") return window.scrollTo({ top: 0, behavior: "smooth" });
      navigate("/accueil-v2");
      return window.scrollTo({ top: 0 });
    }
    if (preview && item.target === "contact") {
      navigate("/profil-v2");
      return window.scrollTo({ top: 0 });
    }
    if (preview && item.target === "reviews") {
      navigate("/avis-v2");
      return window.scrollTo({ top: 0 });
    }
    if (item.target === "menu") {
      if (atHome && !tab) return window.scrollTo({ top: 0, behavior: "smooth" });
      return navigate("/");
    }
    navigate(`/?tab=${item.target}`);
    window.scrollTo({ top: 0 });
  };

  return (
    <nav ref={navRef} className="hs-nav" aria-label="Menu principal">
      <div className="hs-nav-bar">
        {items.map((item) => {
          const isShop = item.kind === "tab" && item.target === "menu";
          const Icon = isShop ? ShoppingBag : getNavIcon(item.icon);
          const label = isShop ? "Boutique" : item.label;
          const active = isActive(item);
          const badge = item.kind === "route" && item.target === "/chat" && mentionCount > 0;
          return (
            <button key={item.id} aria-label={active ? `${label} — remonter en haut` : label} onClick={() => go(item)} className="hs-nav-btn" data-active={active}>
              <span className="hs-nav-icon">
                {active && (
                  <svg className="hs-nav-ring" viewBox="0 0 40 40" aria-hidden>
                    <circle cx="20" cy="20" r={R} className="hs-nav-ring-track" />
                    <circle cx="20" cy="20" r={R} className="hs-nav-ring-bar" pathLength={1} />
                  </svg>
                )}
                <Icon size={19} />
              </span>
              <span className="hs-nav-label">{label}</span>
              {badge && <span className="hs-nav-badge">{mentionCount > 99 ? "99+" : mentionCount}</span>}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
