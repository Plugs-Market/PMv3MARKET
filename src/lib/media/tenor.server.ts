/**
 * Proxy Tenor v1 côté serveur (TanStack Start).
 * Reproduit le comportement de l'edge function `tenor-search`.
 */

const CLIENT_KEY = "plugs_market_v2";

export type TenorGif = {
  id: string;
  title: string;
  preview: string;
  url: string;
  width: number;
  height: number;
};

function normalize(results: any[]): TenorGif[] {
  return (results || [])
    .slice(0, 40)
    .map((r: any) => {
      const m = r.media_formats || r.media?.[0] || {};
      const tiny = m.tinygif || m.nanogif || m.gif;
      const full = m.gif || m.mediumgif || tiny;
      return {
        id: String(r.id),
        title: r.content_description || r.title || "",
        preview: tiny?.url || full?.url,
        url: full?.url || tiny?.url,
        width: full?.dims?.[0] || 200,
        height: full?.dims?.[1] || 200,
      };
    })
    .filter((x: any) => x.preview && x.url) as TenorGif[];
}

export async function searchTenor(input: { action?: string; q?: string; limit?: number }) {
  const key = process.env["TENOR_API_KEY"] || "LIVDSRZULELA";
  const action = input.action === "search" ? "search" : "trending";
  const q = typeof input.q === "string" ? input.q.trim().slice(0, 80) : "";
  const limit = Math.max(1, Math.min(Number(input.limit) || 24, 40));
  const locale = "fr_FR";

  const base = action === "search" && q
    ? `https://g.tenor.com/v1/search?q=${encodeURIComponent(q)}&`
    : `https://g.tenor.com/v1/trending?`;
  const url = `${base}key=${key}&client_key=${CLIENT_KEY}&limit=${limit}&media_filter=minimal&locale=${locale}&contentfilter=high`;

  const r = await fetch(url);
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    console.error("Tenor error", r.status, text.slice(0, 200));
    return { success: false as const, error: `Tenor ${r.status}`, gifs: [] as TenorGif[] };
  }
  const data = await r.json();
  return { success: true as const, gifs: normalize(data.results || []) };
}
