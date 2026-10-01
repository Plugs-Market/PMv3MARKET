import BlogPostPage from "@/pages/blog/BlogPostPage";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

/** Blog du thème Bulles : même contenu que le blog actuel, habillage Bulles. */
export default function BlogPostShapes() {
  return (
    <div className="hs-root hs-cart hs-blog bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-cart-inner">
        <BlogPostPage bubbles />
      </div>
      <ShapesNav />
    </div>
  );
}
