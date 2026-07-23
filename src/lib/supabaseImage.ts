/**
 * Transform a Supabase Storage public URL into a resized/optimized render URL.
 * Falls back to the original URL for non-Supabase or already-transformed URLs.
 *
 * Example:
 *   /storage/v1/object/public/product-images/foo.jpg
 * → /storage/v1/render/image/public/product-images/foo.jpg?width=400&quality=70&resize=cover
 */
export function optimizedStorageUrl(
  url: string | null | undefined,
  opts: { width?: number; height?: number; quality?: number; resize?: "cover" | "contain" | "fill" } = {}
): string {
  if (!url) return "";
  if (!url.includes("/storage/v1/object/public/")) return url;
  const { width = 400, height, quality = 70, resize = "cover" } = opts;
  const base = url.replace("/storage/v1/object/public/", "/storage/v1/render/image/public/");
  const [path, existingQs] = base.split("?");
  const params = new URLSearchParams(existingQs || "");
  params.set("width", String(width));
  if (height) params.set("height", String(height));
  params.set("quality", String(quality));
  params.set("resize", resize);
  // Force the storage transformer to keep an iOS/Telegram-friendly image format.
  // Without this, the transformer often returns WebP, which can render as a
  // broken/black image in some Telegram Mini App/PWA WebViews even with a 200 response.
  params.set("format", "origin");
  return `${path}?${params.toString()}`;
}
