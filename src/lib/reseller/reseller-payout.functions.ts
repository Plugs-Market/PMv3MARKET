import { createServerFn } from "@tanstack/react-start";

export const resellerPayoutAction = createServerFn({ method: "POST" })
  .validator((input: { body: Record<string, any> }) => input)
  .handler(async ({ data }) => {
    const { handleResellerPayout } = await import("./reseller-payout.server");
    return handleResellerPayout(data.body);
  });
