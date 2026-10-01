/**
 * Thème "bubbles" — formes CSS arrondies, couleurs de la palette admin.
 * Pages dédiées : accueil (et ses onglets ?tab=). Les autres pages utilisent
 * les pages neon en fallback (même adresse, mêmes liens).
 */
import { lazy } from "react";
import ProfilePanelRedirect from "@/components/ProfilePanelRedirect";
import type { BuiltinTheme } from "../registry";

const loaders = {
  index: () => import("./pages/BubblesIndex"),
  cart: () => import("./pages/CartShapes"),
  blog: () => import("./pages/BlogShapes"),
  blogCat: () => import("./pages/BlogCategoryShapes"),
  blogPost: () => import("./pages/BlogPostShapes"),
  infos: () => import("./pages/InfosShapes"),
  gifts: () => import("./pages/GiftsShapes"),
  lotteries: () => import("./pages/LotteriesShapes"),
  rocket: () => import("./pages/RocketShapes"),
  product: () => import("./pages/ProductShapes"),
};

let preloaded = false;
/** Prépare en arrière-plan toutes les pages Bulles (navigation instantanée). */
export function preloadBubblesPages() {
  if (preloaded || typeof window === "undefined") return;
  preloaded = true;
  const run = () => Object.values(loaders).forEach((l) => void l().catch(() => {}));
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}

const BubblesIndex = lazy(loaders.index);
const CartShapes = lazy(loaders.cart);
const BlogShapes = lazy(loaders.blog);
const BlogCategoryShapes = lazy(loaders.blogCat);
const BlogPostShapes = lazy(loaders.blogPost);
const InfosShapes = lazy(loaders.infos);
const GiftsShapes = lazy(loaders.gifts);
const LotteriesShapes = lazy(loaders.lotteries);
const RocketShapes = lazy(loaders.rocket);
const ProductShapes = lazy(loaders.product);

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
