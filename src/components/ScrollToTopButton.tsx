import { useEffect, useState } from "react";
import { ChevronUp } from "lucide-react";
import { scrollToPageTop } from "@/lib/scroll";

interface ScrollToTopButtonProps {
  /** px scrolled before the button appears */
  threshold?: number;
  /** distance from bottom in px (must sit above the BottomNav which is bottom-6 h-12) */
  bottomOffset?: number;
}

const SIZE = 44;
const STROKE = 2.5;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const ScrollToTopButton = ({ threshold = 400, bottomOffset = 96 }: ScrollToTopButtonProps) => {
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const docHeight =
        (document.scrollingElement?.scrollHeight ?? document.documentElement.scrollHeight) -
        window.innerHeight;
      const p = docHeight > 0 ? Math.min(1, Math.max(0, y / docHeight)) : 0;
      setProgress(p);
      setVisible(y > threshold);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [threshold]);

  // Masquer le bouton quand le clavier virtuel est ouvert (mobile)
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : undefined;
    if (!vv) return;
    const onResize = () => {
      setKeyboardOpen(window.innerHeight - vv.height > 150);
    };
    onResize();
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  if (!visible || keyboardOpen) return null;


  const dashOffset = CIRCUMFERENCE * (1 - progress);

  return (
    <button
      type="button"
      onClick={() => scrollToPageTop()}
      aria-label="Remonter en haut"
      className="fixed right-5 z-40 rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow flex items-center justify-center text-primary transition-all duration-300 hover:bg-primary/10 active:scale-95 animate-fade-in"
      style={{ bottom: `${bottomOffset}px`, width: SIZE, height: SIZE }}
    >
      <svg
        className="absolute inset-0 -rotate-90 pointer-events-none"
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
      >
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="hsl(var(--muted) / 0.35)"
          strokeWidth={STROKE}
        />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          style={{
            transition: "stroke-dashoffset 120ms linear",
            filter: "drop-shadow-sm(0 0 4px hsl(var(--primary) / 0.7))",
          }}
        />
      </svg>
      <ChevronUp size={20} className="relative" />
    </button>
  );
};

export default ScrollToTopButton;
