import { createServerFn } from "@tanstack/react-start";

export const resellerPayoutAction = createServerFn({ method: "POST" })
  .inputValidator((input: { body: Record<string, any> }) => input)
  .handler(async ({ data }) => {
    const { handleResellerPayout } = await import("./reseller-payout.server");
    return handleResellerPayout(data.body);
  });
