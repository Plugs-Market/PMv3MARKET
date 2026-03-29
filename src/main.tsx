import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Content protection: disable right-click, drag, keyboard shortcuts
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("dragstart", (e) => e.preventDefault());
document.addEventListener("keydown", (e) => {
  // Block Ctrl+S, Ctrl+U, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, F12
  if (
    (e.ctrlKey && (e.key === "s" || e.key === "u" || e.key === "S" || e.key === "U")) ||
    (e.ctrlKey && e.shiftKey && ["I", "i", "J", "j", "C", "c"].includes(e.key)) ||
    e.key === "F12"
  ) {
    e.preventDefault();
  }
});

createRoot(document.getElementById("root")!).render(<App />);
