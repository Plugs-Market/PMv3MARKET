import { useEffect, useState } from "react";
import { ChevronUp } from "lucide-react";
import { scrollToPageTop } from "@/lib/scroll";

const R = 17, C = 2 * Math.PI * R;

/** Bulle « remonter en haut » accrochée au coin haut droit de la barre Bulles. */
export default function ScrollTopBubble({ threshold = 400 }: { threshold?: number }) {
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const y = window.scrollY || 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const vv = window.visualViewport;
      const keyboard = vv ? window.innerHeight - vv.height > 150 : false;
      setProgress(max > 0 ? Math.round(Math.min(1, y / max) * 50) / 50 : 0);
      setVisible(y > threshold && !keyboard);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.visualViewport?.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.visualViewport?.removeEventListener("resize", onScroll);
    };
  }, [threshold]);

  return (
    <button type="button" className="hs-nav-top" data-visible={visible} aria-label="Remonter en haut"
      tabIndex={visible ? 0 : -1} aria-hidden={!visible} onClick={() => scrollToPageTop()}>
      <svg className="hs-nav-top-svg" viewBox="0 0 40 40" aria-hidden>
        <circle cx="20" cy="20" r={R} className="hs-nav-top-track" />
        <circle cx="20" cy="20" r={R} className="hs-nav-top-ring" strokeDasharray={C} strokeDashoffset={C * (1 - progress)} />
      </svg>
      <ChevronUp size={17} />
    </button>
  );
}
