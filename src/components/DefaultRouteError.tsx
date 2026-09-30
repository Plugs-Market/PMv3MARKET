import type { ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { reportLovableError } from "@/lib/lovable-error-reporting";

/**
 * Écran d'erreur par défaut du routeur.
 * Journalise l'erreur brute (stack conservée) puis propose de réessayer.
 */
export function DefaultRouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();

  useEffect(() => {
    console.error(error);
    reportLovableError(error, { boundary: "tanstack_default_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-display text-xl font-bold">Cette page n'a pas pu se charger</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Une erreur est survenue pendant l'affichage. Vous pouvez réessayer ou revenir à l'accueil.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            void router.invalidate();
            reset();
          }}
          className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary"
        >
          Réessayer
        </button>
        <a
          href="/"
          className="rounded-xl border border-border/60 px-4 py-2 text-sm font-semibold text-foreground"
        >
          Accueil
        </a>
      </div>
    </div>
  );
}

export default DefaultRouteError;
