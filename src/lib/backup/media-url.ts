/** Réécriture pure des adresses de stockage d'une autre boutique. */
const STORAGE_RE = /https?:\/\/[^\s"'\\/]+(?:\/[^\s"'\\]*?)?\/storage\/v1\/object\/(public|sign|authenticated)\//g;

export function rewriteStorageUrls(text: string, currentBase: string): string {
  const base = currentBase.replace(/\/+$/, "");
  return text.replace(STORAGE_RE, (m, kind: string) => {
    const target = `${base}/storage/v1/object/${kind}/`;
    return m === target ? m : target;
  });
}

/** Remplace récursivement dans chaînes, tableaux et objets JSON. */
export function rewriteValue(v: unknown, base: string): unknown {
  if (typeof v === "string") return rewriteStorageUrls(v, base);
  if (Array.isArray(v)) return v.map((x) => rewriteValue(x, base));
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = rewriteValue(x, base);
    return o;
  }
  return v;
}
