import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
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
import { ThemeRouter } from "@/themes/ThemeRouter";

const queryClient = new QueryClient();

import { useDiscordActivity } from "@/hooks/useDiscordActivity";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { changelogs } from "@/data/changelogs";

const SESSION_AUTOPOST_KEY = "discord_changelog_autopost_v";
const useChangelogAutoPost = () => {
  useEffect(() => {
    const latest = changelogs[0];
    if (!latest) return;
    // Auto-post réservé aux sessions admin (l'edge function rejette les autres)
    let sessionToken: string | null = null;
    try { sessionToken = localStorage.getItem("plugs_market_token"); } catch { /* ignore */ }
    if (!sessionToken) return;
    const key = `${SESSION_AUTOPOST_KEY}${latest.version}`;
    try { if (sessionStorage.getItem(key)) return; } catch { /* ignore */ }
    try { sessionStorage.setItem(key, "1"); } catch { /* ignore */ }
    supabase.functions.invoke("discord-changelog-autopost", {
      body: {
        session_token: sessionToken,
        latest: { version: latest.version, date: latest.date, title: latest.title, changes: latest.changes },
      },
    }).catch(() => { /* silent */ });
  }, []);
};


const SiteMetaLoader = ({ children }: { children: React.ReactNode }) => {
  useSiteMeta();
  useThemeSettings();
  useDiscordActivity();
  useChangelogAutoPost();
  return <>{children}</>;
};

const App = () => (
  <AppErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <SiteMetaLoader>
        <ThemeProvider>
          <AuthProvider>
            <CartProvider>
              <TooltipProvider>
                <Toaster />
                <Sonner />
                <BrowserRouter>
                  <ScrollToTop />
                  <IpTracker />
                  <PwaInstallPrompt />
                  <ThemeRouter />
                </BrowserRouter>
              </TooltipProvider>
            </CartProvider>
          </AuthProvider>
        </ThemeProvider>
      </SiteMetaLoader>
    </QueryClientProvider>
  </AppErrorBoundary>
);

export default App;
