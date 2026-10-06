import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";
import { useNavigate } from "@/lib/router-compat";
import { useSubdomain } from "@/lib/subdomains/SubdomainContext";

/**
 * Accueil : selon le sous-domaine par lequel le visiteur arrive, on affiche
 * l'accueil normal, une page personnalisée ou une redirection.
 */
function HomeEntry() {
  const subdomain = useSubdomain();
  const navigate = useNavigate();

  useEffect(() => {
    if (subdomain?.mode === "page" && subdomain.target_page_slug) {
      navigate(`/p/${subdomain.target_page_slug}`, { replace: true });
    }
    if (subdomain?.mode === "route" && subdomain.target_page_slug && subdomain.target_page_slug !== "/") {
      navigate(subdomain.target_page_slug, { replace: true });
    }
  }, [subdomain, navigate]);


  if (subdomain?.mode === "redirect") {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Redirection…
      </div>
    );
  }

  return <ThemePage path="/" />;
}

export const Route = createFileRoute("/")({
  head: (ctx) =>
    pageMeta(ctx,
      "Boutique en ligne",
      "Parcourez le catalogue {site} : produits, promotions, avis vérifiés et commande sécurisée.",
      { home: true },
    ),
  component: HomeEntry,
});
