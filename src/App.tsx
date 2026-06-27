import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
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
import Index from "./pages/Index.tsx";
import ProductPage from "./pages/ProductPage.tsx";
import CartPage from "./pages/CartPage.tsx";
import NotFound from "./pages/NotFound.tsx";
import TermsPage from "./pages/TermsPage.tsx";
import PrivacyPage from "./pages/PrivacyPage.tsx";
import BlogHomePage from "./pages/blog/BlogHomePage.tsx";
import BlogCategoryPage from "./pages/blog/BlogCategoryPage.tsx";
import BlogPostPage from "./pages/blog/BlogPostPage.tsx";
import GroupChatPage from "./pages/GroupChatPage.tsx";
import ChatMembersPage from "./pages/ChatMembersPage.tsx";
import InfosPage from "./pages/InfosPage.tsx";
import BannedPage from "./pages/BannedPage.tsx";
import ReferralsPage from "./pages/ReferralsPage.tsx";
import TgInvitePage from "./pages/TgInvitePage.tsx";
import DiscordVerifyPage from "./pages/DiscordVerifyPage.tsx";
import GiftsPage from "./pages/GiftsPage.tsx";
import RouteTransitions from "@/components/RouteTransitions";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import { SkinProvider } from "@/skins/SkinProvider";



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
    const key = `${SESSION_AUTOPOST_KEY}${latest.version}`;
    try { if (sessionStorage.getItem(key)) return; } catch { /* ignore */ }
    try { sessionStorage.setItem(key, "1"); } catch { /* ignore */ }
    supabase.functions.invoke("discord-changelog-autopost", {
      body: { latest: { version: latest.version, date: latest.date, title: latest.title, changes: latest.changes } },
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
      <SkinProvider>
      <AuthProvider>
        <CartProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter>
              <ScrollToTop />
              <IpTracker />
              <PwaInstallPrompt />
              <RouteTransitions>
                {(loc) => (
                  <Routes location={loc}>
                    <Route path="/" element={<Index />} />
                    <Route path="/index" element={<Index />} />
                    <Route path="/product/:id" element={<ProductPage />} />
                    <Route path="/cart" element={<CartPage />} />
                    <Route path="/terms" element={<TermsPage />} />
                    <Route path="/privacy" element={<PrivacyPage />} />
                    <Route path="/blog" element={<BlogHomePage />} />
                    <Route path="/blog/c/:slug" element={<BlogCategoryPage />} />
                    <Route path="/blog/p/:slug" element={<BlogPostPage />} />
                    <Route path="/chat" element={<GroupChatPage />} />
                    <Route path="/chat/members" element={<ChatMembersPage />} />

                    <Route path="/infos" element={<InfosPage />} />
                    <Route path="/banned" element={<BannedPage />} />

                    <Route path="/referrals" element={<ReferralsPage />} />
                    <Route path="/tg-invite" element={<TgInvitePage />} />
                    <Route path="/discord-verify/:token" element={<DiscordVerifyPage />} />
                    <Route path="/gifts" element={<GiftsPage />} />
                  </Routes>
                )}
              </RouteTransitions>
            </BrowserRouter>
          </TooltipProvider>
        </CartProvider>
      </AuthProvider>
      </SkinProvider>
      </SiteMetaLoader>
    </QueryClientProvider>
  </AppErrorBoundary>
);

export default App;
