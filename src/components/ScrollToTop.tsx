import { useEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const ScrollToTop = () => {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  useEffect(() => {
    // Scroll to top on new navigation (PUSH/REPLACE)
    // Don't scroll on POP (back/forward buttons) to preserve scroll position
    if (navigationType !== "POP") {
      window.scrollTo({ top: 1, left: 0, behavior: "auto" });
    }
  }, [pathname, navigationType]);

  return null;
};

export default ScrollToTop;
