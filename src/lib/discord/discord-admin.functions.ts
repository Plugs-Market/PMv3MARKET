import { createServerFn } from "@tanstack/react-start";

export const discordAdminAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleAdminDiscord } = await import("./discord-admin.server");
    return handleAdminDiscord((data ?? {}) as Record<string, any>);
  });

export const discordChangelogAutopostAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleDiscordChangelogAutopost } = await import("./discord-autopost.server");
    return handleDiscordChangelogAutopost(data);
  });

export const discordProductAutopostAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleDiscordProductAutopost } = await import("./discord-autopost.server");
    return handleDiscordProductAutopost(data);
  });

export const discordProductAutopostVerifyAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleDiscordProductAutopostVerify } = await import("./discord-autopost.server");
    return handleDiscordProductAutopostVerify(data);
  });

export const discordActivityConfigAction = createServerFn({ method: "POST" }).handler(async () => {
  const { handleDiscordActivityConfig } = await import("./discord-autopost.server");
  return handleDiscordActivityConfig();
});
