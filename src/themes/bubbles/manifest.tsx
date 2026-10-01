/**
 * Thème "bubbles" — formes CSS arrondies, couleurs de la palette admin.
 * Pages dédiées : accueil (et ses onglets ?tab=). Les autres pages utilisent
 * les pages neon en fallback (même adresse, mêmes liens).
 */
import { lazy } from "react";
import ProfilePanelRedirect from "@/components/ProfilePanelRedirect";
import type { BuiltinTheme } from "../registry";

const BubblesIndex = lazy(() => import("./pages/BubblesIndex"));
const CartShapes = lazy(() => import("./pages/CartShapes"));
const BlogShapes = lazy(() => import("./pages/BlogShapes"));
const BlogCategoryShapes = lazy(() => import("./pages/BlogCategoryShapes"));
const BlogPostShapes = lazy(() => import("./pages/BlogPostShapes"));
const InfosShapes = lazy(() => import("./pages/InfosShapes"));
const GiftsShapes = lazy(() => import("./pages/GiftsShapes"));
const LotteriesShapes = lazy(() => import("./pages/LotteriesShapes"));
const RocketShapes = lazy(() => import("./pages/RocketShapes"));
const ProductShapes = lazy(() => import("./pages/ProductShapes"));

export const bubblesTheme: BuiltinTheme = {
  slug: "bubbles",
  name: "Bulles",
  version: "1.0.0",
  description: "Formes arrondies en bulles, sections en verre, couleurs de votre palette admin.",
  routes: [
    { path: "/", element: <BubblesIndex /> },
    { path: "/index", element: <BubblesIndex /> },
    { path: "/cart", element: <CartShapes /> },
    { path: "/product/:id", element: <ProductShapes /> },
    { path: "/games", element: <ProfilePanelRedirect panel="games" /> },
    { path: "/referrals", element: <ProfilePanelRedirect panel="referrals" /> },
    { path: "/infos", element: <InfosShapes /> },
    { path: "/gifts", element: <GiftsShapes /> },
    { path: "/lotteries", element: <LotteriesShapes /> },
    { path: "/rocket", element: <RocketShapes /> },
    { path: "/blog", element: <BlogShapes /> },
    { path: "/blog/c/:slug", element: <BlogCategoryShapes /> },
    { path: "/blog/p/:slug", element: <BlogPostShapes /> },
  ],
};
