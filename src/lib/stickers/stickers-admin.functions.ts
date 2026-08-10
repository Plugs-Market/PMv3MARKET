import { createServerFn } from "@tanstack/react-start";

type Upload = { name?: string; type?: string; data: string };

export const fetchStickerLibrary = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { listStickerLibrary } = await import("./stickers-admin.server");
    return listStickerLibrary(data.sessionToken);
  });

export const createStickerPack = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; name: string; cover?: Upload | null }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { createStickerPackRow } = await import("./stickers-admin.server");
    return createStickerPackRow(data.sessionToken, { name: data.name, cover: data.cover ?? null });
  });

export const updateStickerPackCover = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; packId: string; cover: Upload }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { updateStickerPackCoverRow } = await import("./stickers-admin.server");
    return updateStickerPackCoverRow(data.sessionToken, { packId: data.packId, cover: data.cover });
  });

export const removeStickerPack = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; packId: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { deleteStickerPackRow } = await import("./stickers-admin.server");
    return deleteStickerPackRow(data.sessionToken, data.packId);
  });

export const addStickers = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; packId: string; files: Upload[] }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { addStickerRows } = await import("./stickers-admin.server");
    return addStickerRows(data.sessionToken, { packId: data.packId, files: data.files });
  });

export const removeSticker = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; stickerId: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { deleteStickerRow } = await import("./stickers-admin.server");
    return deleteStickerRow(data.sessionToken, data.stickerId);
  });

export const createEmojiPack = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; name: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { createEmojiPackRow } = await import("./stickers-admin.server");
    return createEmojiPackRow(data.sessionToken, data.name);
  });

export const removeEmojiPack = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; packId: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { deleteEmojiPackRow } = await import("./stickers-admin.server");
    return deleteEmojiPackRow(data.sessionToken, data.packId);
  });

export const addEmoji = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; packId: string; shortcode: string; file: Upload }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { addEmojiRow } = await import("./stickers-admin.server");
    return addEmojiRow(data.sessionToken, { packId: data.packId, shortcode: data.shortcode, file: data.file });
  });

export const removeEmoji = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; emojiId: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { deleteEmojiRow } = await import("./stickers-admin.server");
    return deleteEmojiRow(data.sessionToken, data.emojiId);
  });
