import { createServerFn } from "@tanstack/react-start";

export const chatAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, unknown>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleChatAction } = await import("./group-chat.server");
    return handleChatAction((data ?? {}) as Record<string, any>);
  });
