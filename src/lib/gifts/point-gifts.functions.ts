import { createServerFn } from "@tanstack/react-start";

export const fetchPointGift = createServerFn({ method: "POST" })
  .inputValidator((input: { code: string; session_token?: string | null }) => input)
  .handler(async ({ data }) => {
    const { getPointGift } = await import("./point-gifts.server");
    return getPointGift(data.code, data.session_token ?? null);
  });

export const claimPointGiftFn = createServerFn({ method: "POST" })
  .inputValidator((input: { code: string; session_token?: string | null }) => input)
  .handler(async ({ data }) => {
    const { claimPointGift } = await import("./point-gifts.server");
    return claimPointGift(data.code, data.session_token ?? null);
  });
