import { createServerFn } from "@tanstack/react-start";

export const telegramAdminAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleAdminTelegram } = await import("./telegram-admin.server");
    return handleAdminTelegram((data ?? {}) as Record<string, any>);
  });
