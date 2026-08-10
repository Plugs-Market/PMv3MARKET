import { createServerFn } from "@tanstack/react-start";

export const resellerPayoutAction = createServerFn({ method: "POST" })
  .inputValidator((input: { body: Record<string, any> }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleResellerPayout } = await import("./reseller-payout.server");
    return handleResellerPayout(data.body);
  });
