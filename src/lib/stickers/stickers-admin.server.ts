/**
 * Gestion admin des packs de stickers et emojis personnalisés (TanStack Start).
 * Reproduit exactement le comportement de l'edge function `admin-stickers`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

const allowedImageTypes = new Set(["image/png", "image/webp", "image/gif", "image/jpeg"]);

export type UploadPayload = { name?: string; type?: string; data: string };

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || `pack-${Date.now()}`
  );
}

function base64ToBytes(value: string) {
  const clean = value.includes(",") ? value.slice(value.indexOf(",") + 1) : value;
  return Uint8Array.from(atob(clean), (character) => character.charCodeAt(0));
}

async function uploadImage(file: UploadPayload, folder: string): Promise<string> {
  const ext = (file.name?.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${folder}/${crypto.randomUUID()}.${ext || "png"}`;
  const bytes = base64ToBytes(file.data);
  const { error } = await (supabaseAdmin as any).storage
    .from("chat-stickers")
    .upload(path, bytes, { contentType: file.type || "image/png", upsert: false, cacheControl: "31536000, immutable" });
  if (error) throw new Error(error.message);
  const { data } = (supabaseAdmin as any).storage.from("chat-stickers").getPublicUrl(path);
  return data.publicUrl as string;
}

export async function listStickerLibrary(token: unknown) {
  await requireAdmin(token);
  const db = supabaseAdmin as any;
  const [packs, stickers, ePacks, emojis] = await Promise.all([
    db.from("sticker_packs").select("*").order("position").order("created_at"),
    db.from("stickers").select("*").order("position").order("created_at"),
    db.from("custom_emoji_packs").select("*").order("position").order("created_at"),
    db.from("custom_emojis").select("*").order("position").order("created_at"),
  ]);
  return {
    sticker_packs: packs.data ?? [],
    stickers: stickers.data ?? [],
    emoji_packs: ePacks.data ?? [],
    emojis: emojis.data ?? [],
  };
}

export async function createStickerPackRow(token: unknown, input: { name: string; cover?: UploadPayload | null }) {
  await requireAdmin(token);
  const name = String(input.name ?? "").trim();
  if (!name) throw new Error("Nom requis");
  let coverUrl: string | null = null;
  if (input.cover?.data) {
    if (input.cover.type && !allowedImageTypes.has(input.cover.type)) throw new Error("Format non supporté");
    coverUrl = await uploadImage(input.cover, "covers");
  }
  const slug = `${slugify(name)}-${crypto.randomUUID().slice(0, 6)}`;
  const { data, error } = await (supabaseAdmin as any)
    .from("sticker_packs")
    .insert({ name, slug, cover_url: coverUrl })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return { pack: data };
}

export async function updateStickerPackCoverRow(token: unknown, input: { packId: string; cover: UploadPayload }) {
  await requireAdmin(token);
  if (!input.packId) throw new Error("pack_id requis");
  if (!input.cover?.data) throw new Error("Fichier requis");
  if (input.cover.type && !allowedImageTypes.has(input.cover.type)) throw new Error("Format non supporté");
  const coverUrl = await uploadImage(input.cover, "covers");
  const { data, error } = await (supabaseAdmin as any)
    .from("sticker_packs")
    .update({ cover_url: coverUrl })
    .eq("id", input.packId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return { pack: data };
}

export async function deleteStickerPackRow(token: unknown, packId: string) {
  await requireAdmin(token);
  if (!packId) throw new Error("pack_id requis");
  await (supabaseAdmin as any).from("sticker_packs").delete().eq("id", packId);
  return { success: true as const };
}

export async function addStickerRows(token: unknown, input: { packId: string; files: UploadPayload[] }) {
  await requireAdmin(token);
  if (!input.packId) throw new Error("pack_id requis");
  const files = (input.files ?? []).slice(0, 30);
  if (!files.length) throw new Error("Aucun fichier");
  const db = supabaseAdmin as any;
  const { data: existing } = await db
    .from("stickers")
    .select("position")
    .eq("pack_id", input.packId)
    .order("position", { ascending: false })
    .limit(1);
  let pos = (existing?.[0]?.position ?? -1) + 1;

  const inserted: any[] = [];
  const rejected: string[] = [];
  for (const file of files) {
    if (!file?.data) {
      rejected.push("Fichier vide");
      continue;
    }
    if (file.type && !allowedImageTypes.has(file.type)) {
      rejected.push(`${file.name ?? "fichier"}: format non supporté`);
      continue;
    }
    const url = await uploadImage(file, `stickers/${input.packId}`);
    const { data, error } = await db
      .from("stickers")
      .insert({ pack_id: input.packId, image_url: url, position: pos++ })
      .select()
      .single();
    if (error) rejected.push(`${file.name ?? "fichier"}: ${error.message}`);
    else if (data) inserted.push(data);
  }
  if (inserted.length === 0) throw new Error(rejected[0] || "Aucun sticker ajouté");
  return { stickers: inserted };
}

export async function deleteStickerRow(token: unknown, stickerId: string) {
  await requireAdmin(token);
  if (!stickerId) throw new Error("sticker_id requis");
  await (supabaseAdmin as any).from("stickers").delete().eq("id", stickerId);
  return { success: true as const };
}

export async function createEmojiPackRow(token: unknown, name: string) {
  await requireAdmin(token);
  const clean = String(name ?? "").trim();
  if (!clean) throw new Error("Nom requis");
  const slug = `${slugify(clean)}-${crypto.randomUUID().slice(0, 6)}`;
  const { data, error } = await (supabaseAdmin as any)
    .from("custom_emoji_packs")
    .insert({ name: clean, slug })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return { pack: data };
}

export async function deleteEmojiPackRow(token: unknown, packId: string) {
  await requireAdmin(token);
  if (!packId) throw new Error("pack_id requis");
  await (supabaseAdmin as any).from("custom_emoji_packs").delete().eq("id", packId);
  return { success: true as const };
}

export async function addEmojiRow(token: unknown, input: { packId: string; shortcode: string; file: UploadPayload }) {
  await requireAdmin(token);
  const shortcode = String(input.shortcode ?? "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (!input.packId || !shortcode || !input.file?.data) throw new Error("Paramètres invalides");
  if (input.file.type && !allowedImageTypes.has(input.file.type)) throw new Error("Format non supporté");
  const url = await uploadImage(input.file, `emojis/${input.packId}`);
  const db = supabaseAdmin as any;
  const { data: existing } = await db
    .from("custom_emojis")
    .select("position")
    .eq("pack_id", input.packId)
    .order("position", { ascending: false })
    .limit(1);
  const pos = (existing?.[0]?.position ?? -1) + 1;
  const { data, error } = await db
    .from("custom_emojis")
    .insert({ pack_id: input.packId, shortcode, image_url: url, position: pos })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return { emoji: data };
}

export async function deleteEmojiRow(token: unknown, emojiId: string) {
  await requireAdmin(token);
  if (!emojiId) throw new Error("emoji_id requis");
  await (supabaseAdmin as any).from("custom_emojis").delete().eq("id", emojiId);
  return { success: true as const };
}
