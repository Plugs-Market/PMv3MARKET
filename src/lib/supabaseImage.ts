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
  // Le redimensionnement n'existe que sur Supabase hébergé (supabase.co) : un stockage
  // auto-hébergé (VPS) répond 404 sur /render/image -> image cassée.
  if (!hasImageTransformer(url)) return url;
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
  // Marqueur de version des médias produits : adresse stable tant que le fichier ne change pas.
  if (path.includes("/public/product-images/")) params.set("pmprod", productMarker(path));
  return `${path}?${params.toString()}`;
}

/** Empreinte courte et stable d'une chaîne (version d'icône). */
function shortHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/**
 * Adresse d'icône de catégorie versionnée : identique tant que l'admin ne
 * change pas l'image (réutilisée depuis le cache), nouvelle dès qu'il la change.
 * Le paramètre `pmcat` signale au service worker une icône immuable.
 */
export function categoryIconUrl(imageUrl: string | null | undefined, size = 160): string {
  if (!imageUrl) return "";
  const base = optimizedStorageUrl(imageUrl, { width: size, height: size, quality: 72, resize: "cover" });
  return `${base}${base.includes("?") ? "&" : "?"}pmcat=${shortHash(imageUrl)}`;
}

function productMarker(path: string): string {
  const clean = path.replace("/render/image/public/", "/object/public/").split("?")[0];
  let h = 2166136261;
  for (let i = 0; i < clean.length; i++) h = Math.imul(h ^ clean.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Adresse brute (vidéo, image d'origine) d'un média produit avec marqueur de version. */
export function productMediaUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (!url.includes("/public/product-images/") || url.includes("pmprod=")) return url;
  return `${url}${url.includes("?") ? "&" : "?"}pmprod=${productMarker(url)}`;
}

/** true si l'hôte de stockage dispose du service de redimensionnement (Supabase hébergé). */
export function hasImageTransformer(url: string): boolean {
  try {
    const host = new URL(url).host.toLowerCase();
    return host.endsWith(".supabase.co") || host.endsWith(".supabase.in");
  } catch {
    return true; // adresse relative : même stockage que le projet Cloud
  }
}
