import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// La compression est faite par l'hébergement (Lovable) ou le proxy du VPS : jamais par l'app.
const BANNED = [/gzipSync|brotliCompressSync|createGzip|createBrotliCompress/, /new CompressionStream/, /["']content-encoding["']\s*,/i, /compressPublicAssets/];
function walk(d: string, out: string[] = []): string[] {
  for (const n of readdirSync(d)) {
    const f = join(d, n);
    if (statSync(f).isDirectory()) walk(f, out);
    else if (/\.(ts|tsx)$/.test(n) && !n.endsWith(".test.ts")) out.push(f);
  }
  return out;
}
describe("pas de compression de réponse dans l'app", () => {
  it("aucun fichier ne compresse une réponse", () => {
    const hits = [...walk("src"), "vite.config.ts"].filter((f) => BANNED.some((r) => r.test(readFileSync(f, "utf8"))));
    expect(hits).toEqual([]);
  });
});
