// 4.111.0 — Rattrapage du cache des images : les fichiers enregistrés avec
// « no-cache » sont réenregistrés avec un cache d'un an (quelques fichiers par
// signal du panel, pour ne pas surcharger la boutique).
const BUCKETS = [
  "product-images",
  "chat-images",
  "avatars",
  "telegram-images",
  "site-banners",
  "site-banner-videos",
  "chat-stickers",
];
const GOOD = "31536000";
let finished = false;

type Entry = { name: string; id: string | null; metadata?: Record<string, unknown> | null };

export async function fixMediaCache(opts: { maxFiles?: number } = {}) {
  if (finished) return { fixed: 0, done: true };
  const max = opts.maxFiles ?? 10;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  let fixed = 0;
  let scanned = 0;
  for (const bucket of BUCKETS) {
    const queue = [""];
    while (queue.length && fixed < max && scanned < 2000) {
      const dir = queue.shift()!;
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await supabaseAdmin.storage
          .from(bucket)
          .list(dir, { limit: 100, offset });
        if (error || !data?.length) break;
        for (const e of data as Entry[]) {
          scanned++;
          const path = dir ? `${dir}/${e.name}` : e.name;
          if (!e.id) { queue.push(path); continue; }
          const cc = String(e.metadata?.["cacheControl"] ?? "");
          if (cc.includes(GOOD) || fixed >= max) continue;
          const dl = await supabaseAdmin.storage.from(bucket).download(path);
          if (dl.error || !dl.data) continue;
          const up = await supabaseAdmin.storage.from(bucket).upload(path, dl.data, {
            upsert: true,
            cacheControl: "31536000, immutable",
            contentType: String(e.metadata?.["mimetype"] ?? dl.data.type ?? "application/octet-stream"),
          });
          if (!up.error) fixed++;
        }
        if (data.length < 100) break;
      }
    }
    if (fixed >= max) break;
  }
  if (fixed === 0 && scanned < 2000) finished = true;
  return { fixed, done: finished };
}
