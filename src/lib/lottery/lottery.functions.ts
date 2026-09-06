import { createServerFn } from "@tanstack/react-start";

export const lotteryAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, unknown>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleLotteryAction } = await import("./lottery.server");
    return handleLotteryAction((data ?? {}) as Record<string, any>);
  });
