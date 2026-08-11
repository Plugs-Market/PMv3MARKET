import React, { type ReactNode } from "react";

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

    // Un déploiement/rebuild invalide les anciens chunks : le navigateur ne peut
    // plus charger un module et l'écran devient blanc. On recharge une seule fois.
    const message = String(error?.message ?? "");
    const isChunkError =
      /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|ChunkLoadError/i.test(
        message,
      );
    if (isChunkError && typeof window !== "undefined") {
      try {
        if (!sessionStorage.getItem("pmv2_chunk_reload")) {
          sessionStorage.setItem("pmv2_chunk_reload", "1");
          window.location.reload();
          return;
        }
      } catch {
        /* stockage indisponible : on affiche simplement l'écran d'erreur */
      }
    }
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