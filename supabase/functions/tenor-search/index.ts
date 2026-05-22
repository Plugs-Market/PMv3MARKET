// Proxy léger vers l'API Tenor v1 (clé démo publique Google/Tenor)
// Pas de configuration nécessaire — clé partagée par la doc officielle Tenor.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TENOR_KEY = Deno.env.get("TENOR_API_KEY") || "LIVDSRZULELA"; // demo key publique
const CLIENT_KEY = "plugs_market_v2";

interface CacheEntry { ts: number; data: unknown }
const cache = new Map<string, CacheEntry>();
const TTL = 5 * 60 * 1000;

function cacheGet(k: string) {
  const e = cache.get(k);
  if (!e) return null;
  if (Date.now() - e.ts > TTL) { cache.delete(k); return null; }
  return e.data;
}
function cacheSet(k: string, data: unknown) {
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  cache.set(k, { ts: Date.now(), data });
}

function normalize(results: any[]): any[] {
  return (results || []).slice(0, 40).map((r: any) => {
    const m = r.media_formats || r.media?.[0] || {};
    const tiny = m.tinygif || m.nanogif || m.gif;
    const full = m.gif || m.mediumgif || tiny;
    return {
      id: r.id,
      title: r.content_description || r.title || "",
      preview: tiny?.url || full?.url,
      url: full?.url || tiny?.url,
      width: full?.dims?.[0] || 200,
      height: full?.dims?.[1] || 200,
    };
  }).filter((x: any) => x.preview && x.url);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const action = (body.action as string) || "trending";
    const q = typeof body.q === "string" ? body.q.trim().slice(0, 80) : "";
    const limit = Math.max(1, Math.min(Number(body.limit) || 24, 40));
    const locale = "fr_FR";

    const cacheKey = `${action}:${q}:${limit}`;
    const cached = cacheGet(cacheKey);
    if (cached) return new Response(JSON.stringify(cached), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

    let url = "";
    if (action === "search" && q) {
      url = `https://g.tenor.com/v1/search?q=${encodeURIComponent(q)}&key=${TENOR_KEY}&client_key=${CLIENT_KEY}&limit=${limit}&media_filter=minimal&locale=${locale}&contentfilter=high`;
    } else {
      url = `https://g.tenor.com/v1/trending?key=${TENOR_KEY}&client_key=${CLIENT_KEY}&limit=${limit}&media_filter=minimal&locale=${locale}&contentfilter=high`;
    }

    const r = await fetch(url);
    if (!r.ok) {
      const text = await r.text().catch(() => "");
      console.error("Tenor error", r.status, text);
      return new Response(JSON.stringify({ success: false, error: `Tenor ${r.status}`, detail: text.slice(0, 200) }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const data = await r.json();
    const out = { success: true, gifs: normalize(data.results || []) };
    cacheSet(cacheKey, out);
    return new Response(JSON.stringify(out), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: String(e) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
