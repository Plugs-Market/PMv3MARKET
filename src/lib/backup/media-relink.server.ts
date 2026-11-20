import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { BACKUP_TABLES_ORDERED } from "@/lib/database/backup-tables";
import { rewriteValue } from "./media-url";

/** Tables susceptibles de contenir des adresses de médias. */
const MEDIA_TABLES = [
  "site_settings", "seo_settings", "theme_settings", "themes", "products", "product_variants",
  "categories", "subcategories", "farms", "blog_posts", "blog_categories", "custom_pages",
  "social_links", "stickers", "sticker_packs", "custom_emojis", "custom_emoji_packs",
  "media_albums", "media_album_items", "media_metadata", "nav_menus", "telegram_welcome",
  "lottery_giveaways", "lottery_prizes", "discord_announcements", "key_packs", "faq_items",
].filter((t) => BACKUP_TABLES_ORDERED.includes(t));

export async function relinkMediaUrls({ confirm }: { confirm: boolean }) {
  const base = process.env.SUPABASE_URL;
  if (!base) return { success: false, error: "storage_url_unknown" };
  const db = supabaseAdmin as any;
  const report: { table: string; rows: number }[] = [];
  const errors: string[] = [];
  let total = 0;
  for (const table of MEDIA_TABLES) {
    let changed = 0;
    for (let from = 0; from < 50_000; from += 500) {
      const { data, error } = await db.from(table).select("*").range(from, from + 499);
      if (error) { errors.push(`${table}: ${error.message}`); break; }
      if (!data?.length) break;
      for (const row of data) {
        if (row.id === undefined) continue;
        const patch: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          if (k === "id" || v === null) continue;
          const nv = rewriteValue(v, base);
          if (JSON.stringify(nv) !== JSON.stringify(v)) patch[k] = nv;
        }
        if (!Object.keys(patch).length) continue;
        changed++;
        if (confirm) {
          const { error: uErr } = await db.from(table).update(patch).eq("id", row.id);
          if (uErr) errors.push(`${table}/${row.id}: ${uErr.message}`);
        }
      }
      if (data.length < 500) break;
    }
    if (changed) report.push({ table, rows: changed });
    total += changed;
  }
  return { success: errors.length === 0, preview: !confirm, rows_to_fix: total, tables: report, errors: errors.slice(0, 20) };
}
