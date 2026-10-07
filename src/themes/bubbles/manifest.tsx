/**
 * Thème "bubbles" — formes CSS arrondies, couleurs de la palette admin.
 * Pages dédiées : accueil (et ses onglets ?tab=). Les autres pages utilisent
 * les pages neon en fallback (même adresse, mêmes liens).
 */
import { lazy, type ComponentType } from "react";
import ProfilePanelRedirect from "@/components/ProfilePanelRedirect";
import type { BuiltinTheme } from "../registry";

const loaders = {
  index: () => import("./pages/BubblesIndex"),
  cart: () => import("./pages/CartShapes"),
  blog: () => import("./pages/BlogShapes"),
  blogCat: () => import("./pages/BlogCategoryShapes"),
  blogPost: () => import("./pages/BlogPostShapes"),
  infos: () => import("./pages/InfosShapes"),
  reviews: () => import("./pages/ReviewsShapes"),
  gifts: () => import("./pages/GiftsShapes"),
  lotteries: () => import("./pages/LotteriesShapes"),
  rocket: () => import("./pages/RocketShapes"),
  product: () => import("./pages/ProductShapes"),
};

type Mod = { default: ComponentType };
/** Page paresseuse qui, une fois chargée, s'affiche sans passer par l'écran « Chargement… ». */
function page(loader: () => Promise<Mod>) {
  let Comp: ComponentType | null = null;
  const load = () => loader().then((m) => { Comp = m.default; return m; });
  const Lazy = lazy(load);
  const Page = () => (Comp ? <Comp /> : <Lazy />);
  return Object.assign(Page, { preload: () => load().catch(() => undefined) });
}

const BubblesIndex = page(loaders.index);
const CartShapes = page(loaders.cart);
const BlogShapes = page(loaders.blog);
const BlogCategoryShapes = page(loaders.blogCat);
const BlogPostShapes = page(loaders.blogPost);
const InfosShapes = page(loaders.infos);
const ReviewsShapes = page(loaders.reviews);
const GiftsShapes = page(loaders.gifts);
const LotteriesShapes = page(loaders.lotteries);
const RocketShapes = page(loaders.rocket);
const ProductShapes = page(loaders.product);
const ALL = [BubblesIndex, CartShapes, BlogShapes, BlogCategoryShapes, BlogPostShapes, InfosShapes, ReviewsShapes, GiftsShapes, LotteriesShapes, RocketShapes, ProductShapes];

/** Prépare uniquement la page visée (navigation instantanée sans tout charger). */
export function preloadBubblesPage(path: string, tab?: string | null): Promise<unknown> {
  if (typeof window === "undefined") return Promise.resolve();
  const p = path.split("?")[0];
  const target =
    p === "/" || p === "/index" ? (tab === "reviews" ? ReviewsShapes : BubblesIndex)
    : p === "/avis" ? ReviewsShapes
    : p === "/cart" ? CartShapes
    : p.startsWith("/product/") ? ProductShapes
    : p.startsWith("/blog/p/") ? BlogPostShapes
    : p.startsWith("/blog/c/") ? BlogCategoryShapes
    : p.startsWith("/blog") ? BlogShapes
    : p.startsWith("/infos") ? InfosShapes
    : p === "/gifts" ? GiftsShapes
    : p === "/lotteries" ? LotteriesShapes
    : p === "/rocket" ? RocketShapes
    : null;
  return target ? target.preload() : Promise.resolve();
}

let preloaded = false;
/** Prépare en arrière-plan toutes les pages Bulles (navigation instantanée). */
export function preloadBubblesPages(now = false): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const run = (): Promise<void> => Promise.all(ALL.map((p) => p.preload())).then(() => undefined);
  if (now) return run();
  if (preloaded) return Promise.resolve();
  preloaded = true;
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
  if (w.requestIdleCallback) w.requestIdleCallback(() => void run(), { timeout: 1500 });
  else setTimeout(() => void run(), 600);
  return Promise.resolve();
}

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
    { path: "/avis", element: <ReviewsShapes /> },
    { path: "/gifts", element: <GiftsShapes /> },
    { path: "/lotteries", element: <LotteriesShapes /> },
    { path: "/rocket", element: <RocketShapes /> },
    { path: "/blog", element: <BlogShapes /> },
    { path: "/blog/c/:slug", element: <BlogCategoryShapes /> },
    { path: "/blog/p/:slug", element: <BlogPostShapes /> },
  ],
};
