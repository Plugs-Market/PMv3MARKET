import type { ErrorComponentProps } from "@tanstack/react-router";
// ported from main.tsx — chargé uniquement côté navigateur (shim proxy Discord).
// Import dynamique : le module ne doit jamais entrer dans le graphe SSR.
if (typeof window !== "undefined") {
  void import("@/lib/client-bootstrap");
}


import { useEffect, type ReactNode } from "react";
import { TelegramBanGuard } from "@/components/TelegramBanGuard";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { SITE_SEO } from "@/config/site-seo";
import { fetchSeoHead } from "@/lib/seo/seo.functions";
import { getCurrentSubdomain } from "@/lib/subdomains/subdomains.functions";
import { SubdomainProvider, type PublicSubdomain } from "@/lib/subdomains/SubdomainContext";

import { QueryClientProvider } from "@tanstack/react-query";

import appCss from "@/styles.css?url";
import { preconnectSupabaseScript, themeBootstrapScript, OWN_BACKEND_URL } from "@/lib/head-scripts";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import QueryPersistence from "@/components/QueryPersistence";



import ScrollToTop from "@/components/ScrollToTop";
import IpTracker from "@/components/IpTracker";
import { SessionDeviceRecorder } from "@/components/SessionDeviceRecorder";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { CartProvider } from "@/hooks/useCart";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import { useSiteMeta } from "@/hooks/useSiteMeta";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import TelegramHomeScreenPrompt from "@/components/TelegramHomeScreenPrompt";
import { ThemeProvider } from "@/themes/ThemeProvider";
import { fetchDefaultThemeSlug } from "@/lib/site/site-public.functions";
import ThemePreviewBadge from "@/themes/ThemePreviewBadge";
import RouteTransitions from "@/components/RouteTransitions";
import TelegramSubscriptionGate from "@/components/TelegramSubscriptionGate";
import TelegramViewport from "@/components/TelegramViewport";
import NotFound from "@/pages/NotFound";
import { useDiscordActivity } from "@/hooks/useDiscordActivity";

const SESSION_AUTOPOST_KEY = "discord_changelog_autopost_v";
const useChangelogAutoPost = () => {
  useEffect(() => {
    let sessionToken: string | null = null;
    try {
      sessionToken = localStorage.getItem("plugs_market_token");
    } catch {
      /* ignore */
    }
    if (!sessionToken) return;
    void Promise.all([
      import("@/data/changelogs"),
      import("@/lib/discord/discord-admin-client"),
    ]).then(([{ changelogs }, { discordChangelogAutopostInvoke }]) => {
      const latest = changelogs[0];
      if (!latest) return;
      const key = `${SESSION_AUTOPOST_KEY}${latest.version}`;
      try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
      } catch { /* ignore */ }
      return discordChangelogAutopostInvoke({
        body: {
          session_token: sessionToken,
          latest: {
            version: latest.version,
            date: latest.date,
            title: latest.title,
            changes: latest.changes,
          },
        },
      });
    }).catch(() => { /* silent */ });
  }, []);
};

const SiteMetaLoader = ({ children }: { children: ReactNode }) => {
  useSiteMeta();
  useThemeSettings();
  useDiscordActivity();
  useChangelogAutoPost();
  useEffect(() => {
    const startBackgroundWork = () => {
      void import("@/lib/media-sw").then(({ registerMediaServiceWorker }) => registerMediaServiceWorker());
      void import("@/lib/mediaCache").then(({ purgeLegacyBlobCache }) => purgeLegacyBlobCache());
    };
    const idleWindow = window as Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (idleWindow.requestIdleCallback) {
      const id = idleWindow.requestIdleCallback(startBackgroundWork, { timeout: 3000 });
      return () => idleWindow.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(startBackgroundWork, 1500);
    return () => window.clearTimeout(timer);
  }, []);
  return <>{children}</>;
};


export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  loader: async () => {
    const [seo, subdomain, adminTheme, navMenu] = await Promise.all([
      fetchSeoHead().catch(() => null),
      getCurrentSubdomain().then((r) => r?.subdomain ?? null).catch(() => null),
      fetchDefaultThemeSlug().catch(() => null),
      import("@/lib/pages/pages-public.functions")
        .then(({ fetchActiveNavMenu }) => fetchActiveNavMenu())
        .then((r) => (r?.success ? r.menu : null))
        .catch(() => null),
    ]);
    return { seo, subdomain, adminTheme, navMenu };
  },

  head: ({ loaderData }) => {
    const seo = loaderData?.seo ?? null;
    const title = seo?.title || SITE_SEO.title;
    const description = seo?.description || SITE_SEO.description;
    const author = seo?.author || SITE_SEO.author;
    const image = seo ? seo.image : SITE_SEO.image;
    const twitterSite = seo?.twitterSite || SITE_SEO.twitterSite;
    const robots = seo?.robots || "noarchive, noimageindex";
    const ogType = seo?.ogType || "website";
    return ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
      },
      { name: "robots", content: robots },
      { name: "googlebot", content: robots },
      ...(seo?.verifications ?? []).map((v) => ({ name: v.name, content: v.content })),
      { title },
      { name: "description", content: description },
      { name: "author", content: author },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "theme-color", content: "#09090b" },
      { property: "og:type", content: ogType },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      ...(image ? [{ property: "og:image", content: image }] : []),
      { name: "twitter:card", content: "summary_large_image" },
      ...(twitterSite ? [{ name: "twitter:site", content: twitterSite }] : []),
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      ...(image ? [{ name: "twitter:image", content: image }] : []),
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Orbitron:wght@400;600;700;800;900&family=Inter:wght@300;400;500;600;700;800&display=swap",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&display=swap",
      },
      ...(OWN_BACKEND_URL
        ? [
            {
              rel: "preconnect",
              href: OWN_BACKEND_URL,
              crossOrigin: "anonymous" as const,
            },
            { rel: "dns-prefetch", href: OWN_BACKEND_URL },
          ]
        : []),
    ],

    scripts: [
      { children: preconnectSupabaseScript },
      { children: themeBootstrapScript },
      ...(seo?.jsonLd ? [{ type: "application/ld+json", children: seo.jsonLd }] : []),
    ],
  });
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: () => <NotFound />,
  errorComponent: RootErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const loaderData = Route.useLoaderData();
  const subdomain = (loaderData?.subdomain ?? null) as PublicSubdomain | null;

  // Sous-domaine en mode « redirection » : on renvoie vers la destination.
  useEffect(() => {
    if (subdomain?.mode === "redirect" && subdomain.redirect_url) {
      window.location.replace(subdomain.redirect_url);
    }
  }, [subdomain]);

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <QueryPersistence />
        <SiteMetaLoader>

          <SubdomainProvider value={subdomain}>
          <ThemeProvider forcedTheme={subdomain?.theme_key ?? null} initialTheme={(loaderData as any)?.adminTheme ?? null}>

            <AuthProvider>
              <CartProvider>
                <TooltipProvider>
                  <Toaster />
                  <Sonner />
                  <ScrollToTop />
                  <ThemePreviewBadge />
                  <IpTracker />
                  <PwaInstallPrompt />
                  <TelegramHomeScreenPrompt />
                  <TelegramViewport />
                  <TelegramBanGuard>
                  <SessionDeviceRecorder />
                  <TelegramSubscriptionGate>
                    <RouteTransitions>
                      <Outlet />
                    </RouteTransitions>
                  </TelegramSubscriptionGate>
                  </TelegramBanGuard>
                </TooltipProvider>
              </CartProvider>
            </AuthProvider>
          </ThemeProvider>
          </SubdomainProvider>

        </SiteMetaLoader>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

function RootErrorComponent({ error }: ErrorComponentProps) {
  console.error(error);
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
      <h1 className="font-display text-2xl font-bold">Cette page n'a pas pu être chargée</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Une erreur inattendue est survenue. Réessayez, ou revenez à l'accueil.
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-lg border border-border px-4 py-2 text-sm"
        >
          Réessayer
        </button>
        <a href="/" className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground">
          Accueil
        </a>
      </div>
    </div>
  );
}
