import { createServerFn } from "@tanstack/react-start";

export const shopAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleShopAction } = await import("./shop-admin.server");
    return handleShopAction((data ?? {}) as Record<string, any>);
  });
