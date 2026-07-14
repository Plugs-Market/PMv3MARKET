import { useEffect, useState } from "react";
import { ChevronUp } from "lucide-react";
import { scrollToPageTop } from "@/lib/scroll";

interface ScrollToTopButtonProps {
  /** px scrolled before the button appears */
  threshold?: number;
  /** distance from bottom in px (must sit above the BottomNav which is bottom-6 h-12) */
  bottomOffset?: number;
}

const ScrollToTopButton = ({ threshold = 400, bottomOffset = 96 }: ScrollToTopButtonProps) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      setVisible(y > threshold);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => scrollToPageTop()}
      aria-label="Remonter en haut"
      className="fixed right-4 z-40 h-11 w-11 rounded-full bg-card/90 backdrop-blur-xl card-neon-border neon-glow flex items-center justify-center text-primary neon-shadow transition-all duration-300 hover:bg-primary/10 active:scale-95 animate-fade-in"
      style={{ bottom: `${bottomOffset}px` }}
    >
      <ChevronUp size={22} />
    </button>
  );
};

export default ScrollToTopButton;
