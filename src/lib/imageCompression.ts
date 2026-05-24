// Compression d'image côté client pour réduire le coût Cloud (storage + bandwidth).
// Stratégie: resize à MAX_DIM (longueur du plus grand côté) + conversion WebP qualité 0.82.
// Fallback: si WebP non supporté ou résultat plus gros que l'original, on garde l'original.

const DEFAULT_MAX_DIM = 1600;
const DEFAULT_QUALITY = 0.82;
const DEFAULT_MIN_SIZE = 200 * 1024;
const COMPRESSIBLE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface CompressOptions {
  maxDim?: number;
  quality?: number;
  /** Taille en dessous de laquelle on ne re-encode pas. Défaut 200 Ko. */
  minSizeBytes?: number;
}

async function loadImageBitmap(file: File): Promise<ImageBitmap> {
  // createImageBitmap respecte l'orientation EXIF dans les navigateurs récents.
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" as ImageOrientation });
  } catch {
    return await createImageBitmap(file);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}

export async function compressImage(file: File): Promise<File> {
  // GIF: ne pas toucher (animation perdue si re-encodage)
  if (!COMPRESSIBLE_TYPES.has(file.type)) return file;
  // Petites images (< 200 Ko): inutile de re-encoder
  if (file.size < 200 * 1024) return file;

  try {
    const bitmap = await loadImageBitmap(file);
    const { width: w, height: h } = bitmap;
    const longest = Math.max(w, h);
    const scale = longest > MAX_DIM ? MAX_DIM / longest : 1;
    const targetW = Math.round(w * scale);
    const targetH = Math.round(h * scale);

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) { bitmap.close?.(); return file; }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close?.();

    // Essai WebP en premier
    let blob = await canvasToBlob(canvas, "image/webp", QUALITY);
    let outType = "image/webp";
    let outExt = "webp";

    // Fallback JPEG si WebP indisponible
    if (!blob) {
      blob = await canvasToBlob(canvas, "image/jpeg", QUALITY);
      outType = "image/jpeg";
      outExt = "jpg";
    }
    if (!blob) return file;

    // Si la compression n'a rien gagné, on garde l'original
    if (blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], `${baseName}.${outExt}`, { type: outType, lastModified: Date.now() });
  } catch {
    return file;
  }
}

export async function compressImages(files: File[]): Promise<File[]> {
  // Compression séquentielle pour éviter de saturer la mémoire mobile
  const out: File[] = [];
  for (const f of files) out.push(await compressImage(f));
  return out;
}
