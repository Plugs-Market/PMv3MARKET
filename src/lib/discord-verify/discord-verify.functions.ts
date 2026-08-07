import { createServerFn } from "@tanstack/react-start";

export const discordVerifyAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleDiscordVerify } = await import("./discord-verify.server");
    return handleDiscordVerify((data ?? {}) as Record<string, any>);
  });
