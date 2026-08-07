import { createServerFn } from "@tanstack/react-start";

export const cartAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleCartAction } = await import("./cart.server");
    return handleCartAction((data ?? {}) as Record<string, any>);
  });
