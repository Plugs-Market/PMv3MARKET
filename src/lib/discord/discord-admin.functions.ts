import { createServerFn } from "@tanstack/react-start";

export const discordAdminAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleAdminDiscord } = await import("./discord-admin.server");
    return handleAdminDiscord((data ?? {}) as Record<string, any>);
  });
