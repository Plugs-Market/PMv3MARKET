import { useEffect, useState, useRef } from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigationType } from "react-router-dom";
import { scrollToPageTop } from "@/lib/scroll";


/**
 * Wrap <Routes> to provide smooth crossfade transitions between pages.
 * - Uses native View Transitions API when available (Chrome / mobile Chromium).
 * - Falls back to a short CSS fade for other browsers.
 */
export const RouteTransitions = ({ children }: { children: (location: ReturnType<typeof useLocation>) => React.ReactNode }) => {
  const location = useLocation();
  const [displayLocation, setDisplayLocation] = useState(location);
  const [phase, setPhase] = useState<"idle" | "out">("idle");
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (location === displayLocation || location.pathname + location.search === displayLocation.pathname + displayLocation.search) {
      return;
    }

    const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
    if (typeof doc.startViewTransition === "function") {
      doc.startViewTransition(() => {
        flushSync(() => setDisplayLocation(location));
      });
      return;
    }

    // Fallback: short CSS fade-out → swap → fade-in (handled by `animate-fade-in`)
    setPhase("out");
    const t = setTimeout(() => {
      setDisplayLocation(location);
      setPhase("idle");
    }, 120);
    return () => clearTimeout(t);
  }, [location, displayLocation]);

  return (
    <div
      key={displayLocation.pathname}
      className={
        phase === "out"
          ? "opacity-0 transition-opacity duration-150 ease-out"
          : "route-fade-enter"
      }
    >
      {children(displayLocation)}
    </div>
  );
};

export default RouteTransitions;
