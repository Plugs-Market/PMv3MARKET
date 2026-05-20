export const scrollToPageTop = () => {
  if (typeof window === "undefined") return;

  const applyScroll = () => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    document.scrollingElement?.scrollTo({ top: 0, left: 0, behavior: "auto" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };

  applyScroll();
  requestAnimationFrame(applyScroll);
  window.setTimeout(applyScroll, 60);
};