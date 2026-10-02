/**
 * Thème "neon" — UI actuelle du site (PMv2 original).
 * Re-exporte les pages existantes telles quelles : zéro régression visuelle.
 */
import { lazy } from "react";
import ProfilePanelRedirect from "@/components/ProfilePanelRedirect";
import type { BuiltinTheme } from "../registry";

const Index = lazy(() => import("@/pages/Index"));
const ProductPage = lazy(() => import("@/pages/ProductPage"));
const CartPage = lazy(() => import("@/pages/CartPage"));
const TermsPage = lazy(() => import("@/pages/TermsPage"));
const PrivacyPage = lazy(() => import("@/pages/PrivacyPage"));
const BlogHomePage = lazy(() => import("@/pages/blog/BlogHomePage"));
const BlogCategoryPage = lazy(() => import("@/pages/blog/BlogCategoryPage"));
const BlogPostPage = lazy(() => import("@/pages/blog/BlogPostPage"));
const GroupChatPage = lazy(() => import("@/pages/GroupChatPage"));
const ChatMembersPage = lazy(() => import("@/pages/ChatMembersPage"));
const InfosPage = lazy(() => import("@/pages/InfosPage"));
const BannedPage = lazy(() => import("@/pages/BannedPage"));
const TgInvitePage = lazy(() => import("@/pages/TgInvitePage"));
const DiscordVerifyPage = lazy(() => import("@/pages/DiscordVerifyPage"));
const GiftsPage = lazy(() => import("@/pages/GiftsPage"));
const CustomPage = lazy(() => import("@/pages/CustomPage"));
const RocketPage = lazy(() => import("@/pages/RocketPage"));
const GiftPointsPage = lazy(() => import("@/pages/GiftPointsPage"));
const LotteriesPage = lazy(() => import("@/pages/LotteriesPage"));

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
    { path: "/avis", element: <Index forcedTab="reviews" /> },
    { path: "/banned", element: <BannedPage /> },
    { path: "/referrals", element: <ProfilePanelRedirect panel="referrals" /> },
    { path: "/tg-invite", element: <TgInvitePage /> },
    { path: "/discord-verify/:token", element: <DiscordVerifyPage /> },
    { path: "/gifts", element: <GiftsPage /> },
    { path: "/gift/:code", element: <GiftPointsPage /> },
    { path: "/rocket", element: <RocketPage /> },
    { path: "/games", element: <ProfilePanelRedirect panel="games" /> },
    { path: "/lotteries", element: <LotteriesPage /> },
    { path: "/p/:slug", element: <CustomPage /> },
  ],
};
