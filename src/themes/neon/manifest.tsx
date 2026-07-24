/**
 * Thème "neon" — UI actuelle du site (PMv2 original).
 * Re-exporte les pages existantes telles quelles : zéro régression visuelle.
 */
import Index from "@/pages/Index";
import ProductPage from "@/pages/ProductPage";
import CartPage from "@/pages/CartPage";
import TermsPage from "@/pages/TermsPage";
import PrivacyPage from "@/pages/PrivacyPage";
import BlogHomePage from "@/pages/blog/BlogHomePage";
import BlogCategoryPage from "@/pages/blog/BlogCategoryPage";
import BlogPostPage from "@/pages/blog/BlogPostPage";
import GroupChatPage from "@/pages/GroupChatPage";
import ChatMembersPage from "@/pages/ChatMembersPage";
import InfosPage from "@/pages/InfosPage";
import BannedPage from "@/pages/BannedPage";
import ReferralsPage from "@/pages/ReferralsPage";
import TgInvitePage from "@/pages/TgInvitePage";
import DiscordVerifyPage from "@/pages/DiscordVerifyPage";
import GiftsPage from "@/pages/GiftsPage";
import CustomPage from "@/pages/CustomPage";
import type { BuiltinTheme } from "../registry";

export const neonTheme: BuiltinTheme = {
  slug: "neon",
  name: "Neon Cyber",
  version: "1.0.0",
  description: "Thème original PMv2 — néon cyan/violet, glassmorphism, mobile-first.",
  routes: [
    { path: "/", element: <Index /> },
    { path: "/index", element: <Index /> },
    { path: "/product/:id", element: <ProductPage /> },
    { path: "/cart", element: <CartPage /> },
    { path: "/terms", element: <TermsPage /> },
    { path: "/privacy", element: <PrivacyPage /> },
    { path: "/blog", element: <BlogHomePage /> },
    { path: "/blog/c/:slug", element: <BlogCategoryPage /> },
    { path: "/blog/p/:slug", element: <BlogPostPage /> },
    { path: "/chat", element: <GroupChatPage /> },
    { path: "/chat/members", element: <ChatMembersPage /> },
    { path: "/infos", element: <InfosPage /> },
    { path: "/banned", element: <BannedPage /> },
    { path: "/referrals", element: <ReferralsPage /> },
    { path: "/tg-invite", element: <TgInvitePage /> },
    { path: "/discord-verify/:token", element: <DiscordVerifyPage /> },
    { path: "/gifts", element: <GiftsPage /> },
    { path: "/p/:slug", element: <CustomPage /> },
  ],
};
