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
  const atHome = path === "/" || path === "/index";
  const PROFILE_SUB = ["/lotteries", "/gifts", "/rocket", "/games", "/referrals"];
  const isActive = (item: NavItem) => {
    if (item.kind === "route") {
      if (item.target?.startsWith("/blog")) return path.startsWith("/blog");
      if (item.target?.startsWith("/infos")) return path.startsWith("/infos");
      return path === item.target;
    }
    if (item.kind !== "tab") return false;
    if (item.target === "menu") return (atHome && (!tab || tab === "menu")) || path === "/cart" || path.startsWith("/product/");
    if (item.target === "reviews") return path === "/avis" || (atHome && tab === "reviews");
    if (item.target === "contact" && PROFILE_SUB.includes(path)) return true;
    return atHome && tab === item.target;
  };

  const [pendingId, setPendingId] = useState<string | null>(null);
  // L'état « en cours » s'efface dès que l'adresse a changé.
  useEffect(() => { setPendingId(null); }, [location.pathname, location.search]);

  /** Prépare la seule page visée dès que le doigt touche le bouton. */
  const warm = (item: NavItem) => {
    if (item.kind === "url") return;
    const path = item.kind === "route" ? item.target || "/" : item.target === "reviews" ? "/avis" : "/";
    const tab = item.kind === "tab" && item.target !== "menu" ? item.target : null;
    void import("../manifest").then((m) => m.preloadBubblesPage(path, tab)).catch(() => {});
  };

  const go = (item: NavItem) => {
    if (item.kind === "url") return void window.open(item.target, "_blank", "noopener,noreferrer");
    // « Remonter en haut » seulement si on est vraiment déjà sur cette page.
    if (!pendingId && isActive(item)) {
      if ((window.scrollY || 0) > 8) { scrollToPageTop(); return; }
      // Déjà en haut sur une sous-page de « Boutique » (liste, produit, panier) : retour à l'accueil.
      const isShop = item.kind === "tab" && item.target === "menu";
      const onHomeRoot = atHome && !location.search.replace(/^\?+/, "");
      const isProfile = item.kind === "tab" && item.target === "contact";
      if (isProfile) {
        // Déjà en haut d'une sous-page du Profil : retour à la page Profil.
        window.dispatchEvent(new Event("pm:profile-home"));
        if (atHome && new URLSearchParams(location.search).toString() === "tab=contact") return;
      } else if (!isShop || onHomeRoot) return;
    }
    // Sens de la transition : vers la droite ou la gauche selon la position dans la barre.
    const from = items.findIndex(isActive), to = items.indexOf(item);
    document.documentElement.dataset.hsDir = to >= from ? "next" : "prev";
    setPendingId(item.id);
    const doNav = () => {
      if (item.kind === "route") return navigate(item.target || "/");
      if (item.target === "menu") return navigate("/");
      if (item.target === "reviews") return navigate("/avis");
      navigate(`/?tab=${item.target}`);
    };
    // Une seule transition (gérée par l'app) : pas d'animation ni d'attente ici.
    doNav();
  };

  return (
    <nav ref={navRef} className="hs-nav" aria-label="Menu principal">
      <div className="hs-nav-bar">
        {items.map((item) => {
          const isShop = item.kind === "tab" && item.target === "menu";
          const Icon = isShop ? ShoppingBag : getNavIcon(item.icon);
          const label = isShop ? "Boutique" : item.label;
          const active = pendingId ? pendingId === item.id : isActive(item);
          const badge = item.kind === "route" && item.target === "/chat" && mentionCount > 0;
          return (
            <button key={item.id} aria-label={active ? `${label} — remonter en haut` : label} onPointerDown={() => warm(item)} onClick={() => go(item)} className="hs-nav-btn" data-active={active}>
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
