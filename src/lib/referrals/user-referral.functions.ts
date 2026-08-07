import { createServerFn } from "@tanstack/react-start";

export const userReferralAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, unknown>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleUserReferral } = await import("./user-referral.server");
    return handleUserReferral((data ?? {}) as Record<string, any>);
  });
