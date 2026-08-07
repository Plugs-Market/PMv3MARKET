import { createServerFn } from "@tanstack/react-start";

export const adminWidgetOrderAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleWidgetOrder } = await import("./widget-order.server");
    return handleWidgetOrder(data);
  });
