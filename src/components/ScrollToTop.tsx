import { useEffect, useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "@/lib/router-compat";
import { scrollToPageTop } from "@/lib/scroll";

const ScrollToTop = () => {
  const location = useLocation();
  const navigationType = useNavigationType();

  useEffect(() => {
    if (!("scrollRestoration" in window.history)) return;
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  useLayoutEffect(() => {
    // Scroll to top on new navigation (PUSH/REPLACE)
    // Don't scroll on POP (back/forward buttons) to preserve scroll position
    if (navigationType !== "POP") {
      scrollToPageTop();
    }
  }, [location.key, location.pathname, location.search, navigationType]);

  return null;
};

export default ScrollToTop;
