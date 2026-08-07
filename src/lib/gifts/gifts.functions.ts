import { createServerFn } from "@tanstack/react-start";

export const giftsAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, unknown>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleGiftsAction } = await import("./gifts.server");
    return handleGiftsAction((data ?? {}) as Record<string, any>);
  });
