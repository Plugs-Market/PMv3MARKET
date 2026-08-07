import { useEffect, useState, useRef, type ReactNode } from "react";
import { useLocation, useNavigationType } from "@/lib/router-compat";
import { scrollToPageTop } from "@/lib/scroll";

/**
 * Crossfade entre les pages.
 * - Utilise l'API native View Transitions quand elle est disponible.
 * - Sinon, court fondu CSS.
 */
export const RouteTransitions = ({ children }: { children: ReactNode }) => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const routeKey = location.pathname + location.search;
  const [displayKey, setDisplayKey] = useState(routeKey);
  const [phase, setPhase] = useState<"idle" | "out">("idle");
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (routeKey === displayKey) return;

    // Sur retour/avance navigateur, on laisse la restauration de scroll agir.
    const keepScroll = navigationType === "POP";
    const maybeScroll = () => {
      if (!keepScroll) scrollToPageTop();
    };

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    if (typeof doc.startViewTransition === "function") {
      const t = doc.startViewTransition(() => {
        setDisplayKey(routeKey);
        maybeScroll();
      });
      // Une navigation rapide annule la transition précédente : la promesse est
      // alors rejetée ("Old view transition aborted by new view transition").
      // On l'absorbe pour éviter une unhandled promise rejection.
      void t.finished
        .catch(() => {})
        .finally(maybeScroll);
      return;
    }


    setPhase("out");
    const timer = setTimeout(() => {
      setDisplayKey(routeKey);
      setPhase("idle");
      maybeScroll();
    }, 120);
    return () => clearTimeout(timer);
  }, [routeKey, displayKey, navigationType]);


  return (
    <div
      className={
        phase === "out"
          ? "opacity-0 transition-opacity duration-150 ease-out"
          : "route-fade-enter"
      }
    >
      {children}
    </div>
  );
};

export default RouteTransitions;
