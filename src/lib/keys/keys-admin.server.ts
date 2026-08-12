/**
 * Keys Storage — stockage chiffré de clés de licence / textes et livraison
 * automatique à l'acheteur. Toutes les valeurs sont chiffrées AES-256-GCM
 * (clé serveur `AES_ENCRYPTION_KEY`) ; une empreinte SHA-256 sert uniquement
 * à détecter les doublons sans déchiffrer.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { encryptAES, decryptAES } from "@/lib/crypto/aes.server";

type Supa = any;

const db = () => supabaseAdmin as Supa;

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Masque une valeur : 4 premiers + 2 derniers caractères. */
export function maskValue(plain: string): string {
  const v = String(plain ?? "");
  if (v.length <= 6) return "••••••";
  return `${v.slice(0, 4)}${"•".repeat(Math.min(10, Math.max(4, v.length - 6)))}${v.slice(-2)}`;
}

function err(message: string) {
  return { error: message };
}

/** Compteurs disponibles / utilisées par déclinaison. */
async function variantCounts(): Promise<Record<string, { available: number; used: number }>> {
  const { data } = await db().from("stored_keys").select("variant_id,is_used");
  const out: Record<string, { available: number; used: number }> = {};
  for (const row of (data || []) as any[]) {
    const cur = out[row.variant_id] || { available: 0, used: 0 };
    if (row.is_used) cur.used += 1;
    else cur.available += 1;
    out[row.variant_id] = cur;
  }
  return out;
}

/** Parse un collage multi-lignes ou un CSV (1re colonne = valeur, 2e = note). */
export function parseKeyLines(raw: string): { value: string; note: string | null }[] {
  const out: { value: string; note: string | null }[] = [];
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cells = trimmed.includes(";") ? trimmed.split(";") : trimmed.includes(",") ? trimmed.split(",") : [trimmed];
    const value = (cells[0] ?? "").trim().replace(/^"|"$/g, "");
    if (!value) continue;
    const note = cells.length > 1 ? (cells.slice(1).join(",").trim().replace(/^"|"$/g, "") || null) : null;
    out.push({ value, note });
  }
  return out;
}

export async function handleKeysAction(body: Record<string, any>): Promise<any> {
  const { action, session_token } = body ?? {};
  let admin: { id: string };
  try {
    admin = await requireAdmin(session_token) as { id: string };
  } catch {
    return err("Accès refusé");
  }
  const supa = db();

  try {
    switch (action) {
      /* ------------------------------- Overview ------------------------------ */
      case "overview": {
        const [{ data: packs }, { data: variants }, counts] = await Promise.all([
          supa.from("key_packs").select("*").order("sort_order").order("created_at"),
          supa.from("key_pack_variants").select("*").order("sort_order").order("created_at"),
          variantCounts(),
        ]);
        const enriched = (packs || []).map((p: any) => {
          const vs = (variants || [])
            .filter((v: any) => v.pack_id === p.id)
            .map((v: any) => {
              const c = counts[v.id] || { available: 0, used: 0 };
              return { ...v, available: c.available, used: c.used, total: c.available + c.used, low: c.available <= (v.low_stock_threshold ?? 5) };
            });
          return {
            ...p,
            variants: vs,
            available: vs.reduce((s: number, v: any) => s + v.available, 0),
            used: vs.reduce((s: number, v: any) => s + v.used, 0),
          };
        });
        return { success: true, packs: enriched };
      }

      /* --------------------------------- Packs ------------------------------- */
      case "pack_create": {
        const title = String(body.title ?? "").trim();
        if (!title) return err("Titre requis");
        const { data: last } = await supa.from("key_packs").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
        const { data, error } = await supa
          .from("key_packs")
          .insert({ title, description: body.description ?? null, sort_order: (last?.sort_order ?? 0) + 1 })
          .select()
          .single();
        if (error) throw error;
        return { success: true, pack: data };
      }
      case "pack_update": {
        if (!body.id) return err("id manquant");
        const patch: Record<string, unknown> = {};
        if (body.title !== undefined) patch["title"] = String(body.title).trim();
        if (body.description !== undefined) patch["description"] = body.description;
        if (body.is_active !== undefined) patch["is_active"] = !!body.is_active;
        if (body.sort_order !== undefined) patch["sort_order"] = Number(body.sort_order) || 0;
        const { error } = await supa.from("key_packs").update(patch).eq("id", body.id);
        if (error) throw error;
        return { success: true };
      }
      case "pack_delete": {
        if (!body.id) return err("id manquant");
        const { error } = await supa.from("key_packs").delete().eq("id", body.id);
        if (error) throw error;
        return { success: true };
      }

      /* ------------------------------ Déclinaisons --------------------------- */
      case "variant_create": {
        const label = String(body.label ?? "").trim();
        if (!body.pack_id || !label) return err("pack_id et label requis");
        const { data: last } = await supa
          .from("key_pack_variants").select("sort_order").eq("pack_id", body.pack_id)
          .order("sort_order", { ascending: false }).limit(1).maybeSingle();
        const { data, error } = await supa
          .from("key_pack_variants")
          .insert({
            pack_id: body.pack_id,
            label,
            sort_order: (last?.sort_order ?? 0) + 1,
            low_stock_threshold: Number(body.low_stock_threshold ?? 5) || 0,
          })
          .select()
          .single();
        if (error) throw error;
        return { success: true, variant: data };
      }
      case "variant_update": {
        if (!body.id) return err("id manquant");
        const patch: Record<string, unknown> = {};
        if (body.label !== undefined) patch["label"] = String(body.label).trim();
        if (body.sort_order !== undefined) patch["sort_order"] = Number(body.sort_order) || 0;
        if (body.low_stock_threshold !== undefined) patch["low_stock_threshold"] = Number(body.low_stock_threshold) || 0;
        const { error } = await supa.from("key_pack_variants").update(patch).eq("id", body.id);
        if (error) throw error;
        return { success: true };
      }
      case "variant_delete": {
        if (!body.id) return err("id manquant");
        const { error } = await supa.from("key_pack_variants").delete().eq("id", body.id);
        if (error) throw error;
        return { success: true };
      }
      case "variants_reorder": {
        const ids: string[] = Array.isArray(body.ids) ? body.ids : [];
        for (let i = 0; i < ids.length; i++) {
          await supa.from("key_pack_variants").update({ sort_order: i }).eq("id", ids[i]);
        }
        return { success: true };
      }

      /* -------------------------------- Import ------------------------------- */
      case "keys_import": {
        const variantId = body.variant_id;
        if (!variantId) return err("variant_id manquant");
        const { data: variant } = await supa.from("key_pack_variants").select("id,pack_id").eq("id", variantId).maybeSingle();
        if (!variant) return err("Déclinaison introuvable");

        const parsed = Array.isArray(body.lines)
          ? (body.lines as any[]).map((v) => ({ value: String(v ?? "").trim(), note: null })).filter((r) => r.value)
          : parseKeyLines(String(body.raw ?? ""));
        if (parsed.length === 0) return err("Aucune clé valide détectée");
        if (parsed.length > 5000) return err("Maximum 5000 clés par import");

        const { data: existing } = await supa.from("stored_keys").select("value_hash").eq("variant_id", variantId);
        const known = new Set((existing || []).map((r: any) => r.value_hash));

        const rows: any[] = [];
        let duplicates = 0;
        for (const item of parsed) {
          const hash = await sha256Hex(item.value);
          if (known.has(hash)) { duplicates += 1; continue; }
          known.add(hash);
          rows.push({
            pack_id: variant.pack_id,
            variant_id: variantId,
            value_encrypted: await encryptAES(item.value),
            value_hash: hash,
            note: item.note,
          });
        }
        if (rows.length > 0) {
          for (let i = 0; i < rows.length; i += 200) {
            const { error } = await supa.from("stored_keys").insert(rows.slice(i, i + 200));
            if (error) throw error;
          }
        }
        return { success: true, inserted: rows.length, duplicates };
      }

      /* ------------------------------- Lecture -------------------------------- */
      case "keys_list": {
        const variantId = body.variant_id;
        if (!variantId) return err("variant_id manquant");
        const page = Math.max(0, Number(body.page ?? 0));
        const size = Math.min(100, Math.max(10, Number(body.page_size ?? 50)));
        let q = supa
          .from("stored_keys")
          .select("id,note,is_used,used_at,order_id,user_id,created_at,value_encrypted", { count: "exact" })
          .eq("variant_id", variantId)
          .order("created_at", { ascending: false })
          .range(page * size, page * size + size - 1);
        if (body.filter === "available") q = q.eq("is_used", false);
        if (body.filter === "used") q = q.eq("is_used", true);
        const { data, error, count } = await q;
        if (error) throw error;
        const keys = await Promise.all((data || []).map(async (row: any) => {
          const { value_encrypted, ...rest } = row;
          return { ...rest, masked: maskValue(await decryptAES(value_encrypted)) };
        }));
        return { success: true, keys, total: count ?? keys.length, page, page_size: size };
      }

      case "key_reveal": {
        if (!body.id) return err("id manquant");
        const { data, error } = await supa.from("stored_keys").select("id,value_encrypted").eq("id", body.id).maybeSingle();
        if (error) throw error;
        if (!data) return err("Clé introuvable");
        const adminId = /^[0-9a-f-]{36}$/i.test(String(admin.id)) ? admin.id : null;
        await supa.from("stored_key_reveals").insert({ key_id: data.id, admin_id: adminId });
        return { success: true, value: await decryptAES(data.value_encrypted) };
      }

      case "key_delete": {
        if (!body.id) return err("id manquant");
        const { error } = await supa.from("stored_keys").delete().eq("id", body.id).eq("is_used", false);
        if (error) throw error;
        return { success: true };
      }

      case "keys_purge_used": {
        if (!body.variant_id) return err("variant_id manquant");
        const { error } = await supa.from("stored_keys").delete().eq("variant_id", body.variant_id).eq("is_used", true);
        if (error) throw error;
        return { success: true };
      }

      case "keys_release_order": {
        if (!body.order_id) return err("order_id manquant");
        const { error } = await supa
          .from("stored_keys")
          .update({ is_used: false, used_at: null, order_id: null, order_item_id: null, user_id: null })
          .eq("order_id", body.order_id);
        if (error) throw error;
        return { success: true };
      }

      /* --------------------------- Liaison boutique --------------------------- */
      case "products_list": {
        const { data: products } = await supa
          .from("products").select("id,name,product_type")
          .ilike("product_type", "%KEYS%")
          .order("sort_order");
        const { data: variants } = await supa.from("product_variants").select("id,product_id,label").order("sort_order");
        const list = await Promise.all((products || []).map(async (p: any) => ({
          id: p.id,
          name: await decryptAES(p.name),
          variants: await Promise.all(
            (variants || [])
              .filter((v: any) => v.product_id === p.id)
              .map((v: any) => decryptAES(v.label)),
          ),
        })));
        return { success: true, products: list };

      }

      case "deliver_order": {
        const orderId = String(body.order_id ?? "").trim();
        if (!orderId) return err("order_id manquant");
        const delivered = await deliverStoredKeys(orderId);
        return { success: true, delivered };
      }


      case "links_get": {
        if (!body.product_id) return err("product_id manquant");
        const { data } = await supa.from("key_variant_links").select("*").eq("product_id", body.product_id);
        const { data: product } = await supa.from("products").select("key_pack_id").eq("id", body.product_id).maybeSingle();
        return { success: true, links: data || [], key_pack_id: product?.key_pack_id ?? null };
      }

      case "links_save": {
        const productId = body.product_id;
        if (!productId) return err("product_id manquant");
        const packId = body.pack_id || null;
        const map: Record<string, string> = body.map && typeof body.map === "object" ? body.map : {};
        await supa.from("products").update({ key_pack_id: packId }).eq("id", productId);
        await supa.from("key_variant_links").delete().eq("product_id", productId);
        if (packId) {
          const rows = Object.entries(map)
            .filter(([, keyVariantId]) => !!keyVariantId)
            .map(([label, keyVariantId]) => ({
              product_id: productId,
              variant_label: label === "__default__" ? "" : label,
              key_variant_id: keyVariantId,
            }));
          if (rows.length > 0) {
            const { error } = await supa.from("key_variant_links").insert(rows);
            if (error) throw error;
          }
        }
        return { success: true };
      }

      default:
        return err("Action inconnue");
    }
  } catch (e: any) {
    return err(e?.message || "Erreur serveur");
  }
}

/* -------------------------------------------------------------------------- */
/*  Livraison acheteur                                                         */
/* -------------------------------------------------------------------------- */

/** Clés attribuées à une commande, déchiffrées, groupées par ligne de commande. */
export async function storedKeysForOrders(orderIds: string[]): Promise<Record<string, string[]>> {
  if (!orderIds.length) return {};
  const { data } = await db()
    .from("stored_keys")
    .select("order_item_id,value_encrypted")
    .in("order_id", orderIds)
    .not("order_item_id", "is", null);
  const out: Record<string, string[]> = {};
  for (const row of (data || []) as any[]) {
    const value = await decryptAES(row.value_encrypted);
    (out[row.order_item_id] ||= []).push(value);
  }
  return out;
}

/** Normalise un libellé de déclinaison (casse/espaces). */
export function normalizeVariantLabel(label: string | null | undefined): string {
  return String(label ?? "").trim().toLowerCase();
}

/** Libellé sans le préfixe de groupe (« v2 MARKET — 1 mois » -> « 1 mois »). */
export function variantLabelTail(label: string | null | undefined): string {
  return normalizeVariantLabel(String(label ?? "").replace(/^.*[—–-]\s*/, ""));
}

/**
 * Nombre de clés disponibles par déclinaison de produit.
 * Les clés du dictionnaire sont normalisées : libellé complet ET libellé court.
 */
export async function availableKeysForProduct(productId: string): Promise<Record<string, number> | null> {
  const supa = db();
  const { data: links } = await supa.from("key_variant_links").select("variant_label,key_variant_id").eq("product_id", productId);
  if (!links || links.length === 0) return null;
  const counts = await variantCounts();
  const out: Record<string, number> = {};
  for (const l of links as any[]) {
    const available = counts[l.key_variant_id]?.available ?? 0;
    out[normalizeVariantLabel(l.variant_label)] = available;
    out[variantLabelTail(l.variant_label)] = available;
  }
  return out;
}


/** Déclenche l'attribution des clés d'une commande (idempotent, côté base). */
export async function deliverStoredKeys(orderId: string): Promise<number> {
  const { data } = await db().rpc("deliver_stored_keys", { p_order_id: orderId });
  return Number(data ?? 0);
}
