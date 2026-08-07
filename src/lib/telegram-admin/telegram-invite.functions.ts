import { createServerFn } from "@tanstack/react-start";

export const createTelegramInvitesAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }): Promise<any> => {
    const { createTelegramInvites } = await import("./telegram-invite.server");
    return (await createTelegramInvites((data ?? {}) as Record<string, any>)) as any;
  });
