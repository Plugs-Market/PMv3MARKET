import { createServerFn } from "@tanstack/react-start";

export const shopAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleShopAction } = await import("./shop-admin.server");
    return handleShopAction((data ?? {}) as Record<string, any>);
  });
