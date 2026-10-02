import React, { type ReactNode } from "react";

const CHUNK_RE =
  /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|ChunkLoadError/i;

/** Recharge la page (au plus une fois par 30 s) quand un module de l'app est périmé. */
function reloadForStaleChunk(message: string): boolean {
  if (typeof window === "undefined" || !CHUNK_RE.test(message)) return false;
  try {
    const last = Number(sessionStorage.getItem("pmv2_chunk_reload") || 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem("pmv2_chunk_reload", String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

// Les modules chargés hors de l'affichage (préchargement, navigation) échouent
// sans passer par le composant ci-dessous : on les intercepte aussi.
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (e) => {
    const err = (e as Event & { payload?: unknown }).payload;
    if (reloadForStaleChunk(String((err as Error)?.message ?? "Importing a module script failed"))) e.preventDefault();
  });
  window.addEventListener("unhandledrejection", (e) => {
    reloadForStaleChunk(String((e.reason as Error)?.message ?? e.reason ?? ""));
  });
}

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error) {
    console.error("App runtime error:", error);
    // Un déploiement/rebuild invalide les anciens modules : on recharge.
    reloadForStaleChunk(String(error?.message ?? ""));
  }

  handleReload = () => {
    window.location.reload();
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-6">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center space-y-3">
            <h1 className="font-display text-2xl">Une erreur est survenue</h1>
            <p className="text-muted-foreground text-sm">L’application a rencontré un problème inattendu.</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-primary-foreground font-medium"
            >
              Recharger la page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default AppErrorBoundary;