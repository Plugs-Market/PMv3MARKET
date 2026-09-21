import { createServerFn } from "@tanstack/react-start";

export const contactCartAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleContactCartAction } = await import("./contact-cart.server");
    return handleContactCartAction((data ?? {}) as Record<string, any>);
  });
