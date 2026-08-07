import { useEffect, useState, useRef, type ReactNode } from "react";
import { useLocation } from "@/lib/router-compat";
import { scrollToPageTop } from "@/lib/scroll";

/**
 * Crossfade entre les pages.
 * - Utilise l'API native View Transitions quand elle est disponible.
 * - Sinon, court fondu CSS.
 */
export const RouteTransitions = ({ children }: { children: ReactNode }) => {
  const location = useLocation();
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

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    if (typeof doc.startViewTransition === "function") {
      const t = doc.startViewTransition(() => {
        setDisplayKey(routeKey);
        scrollToPageTop();
      });
      t.finished.finally(() => scrollToPageTop());
      return;
    }

    setPhase("out");
    const timer = setTimeout(() => {
      setDisplayKey(routeKey);
      setPhase("idle");
      scrollToPageTop();
    }, 120);
    return () => clearTimeout(timer);
  }, [routeKey, displayKey]);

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
