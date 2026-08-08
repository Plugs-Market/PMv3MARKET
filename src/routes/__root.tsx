// ported from main.tsx — doit rester le tout premier import (shim proxy Discord)
import "@/lib/client-bootstrap";

import { useEffect, type ReactNode } from "react";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";

import appCss from "@/styles.css?url";
import { preconnectSupabaseScript, themeBootstrapScript } from "@/lib/head-scripts";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import QueryPersistence from "@/components/QueryPersistence";



import ScrollToTop from "@/components/ScrollToTop";
import IpTracker from "@/components/IpTracker";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { CartProvider } from "@/hooks/useCart";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import { useSiteMeta } from "@/hooks/useSiteMeta";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import { ThemeProvider } from "@/themes/ThemeProvider";
import RouteTransitions from "@/components/RouteTransitions";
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
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no",
      },
      { name: "robots", content: "noarchive, noimageindex" },
      { title: "PLUGS MARKET v2" },
      { name: "description", content: "WEB APPLICATION" },
      { name: "author", content: "Lovable" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "theme-color", content: "#09090b" },
      { property: "og:type", content: "website" },
      { property: "og:title", content: "PLUGS MARKET v2" },
      { property: "og:description", content: "WEB APPLICATION" },
      {
        property: "og:image",
        content:
          "https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/6f880688-0929-4186-ad90-a9c28455fac5",
      },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@Lovable" },
      { name: "twitter:title", content: "PLUGS MARKET v2" },
      { name: "twitter:description", content: "WEB APPLICATION" },
      {
        name: "twitter:image",
        content:
          "https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/6f880688-0929-4186-ad90-a9c28455fac5",
      },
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
      {
        rel: "preconnect",
        href: "https://fjnlealojdadgtldlzyy.supabase.co",
        crossOrigin: "anonymous",
      },
      { rel: "dns-prefetch", href: "https://fjnlealojdadgtldlzyy.supabase.co" },
    ],
    scripts: [
      { children: preconnectSupabaseScript },
      { children: themeBootstrapScript },
      { src: "https://telegram.org/js/telegram-web-app.js" },
    ],
  }),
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
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <QueryPersistence />
        <SiteMetaLoader>

          <ThemeProvider>
            <AuthProvider>
              <CartProvider>
                <TooltipProvider>
                  <Toaster />
                  <Sonner />
                  <ScrollToTop />
                  <IpTracker />
                  <PwaInstallPrompt />
                  <RouteTransitions>
                    <Outlet />
                  </RouteTransitions>
                </TooltipProvider>
              </CartProvider>
            </AuthProvider>
          </ThemeProvider>
        </SiteMetaLoader>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

function RootErrorComponent({ error }: { error: Error }) {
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
