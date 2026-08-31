import { createServerFn } from "@tanstack/react-start";

export const telegramGateAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }): Promise<any> => {
    const { handleTelegramGate } = await import("./telegram-gate.server");
    return (await handleTelegramGate((data ?? {}) as Record<string, any>)) as any;
  });
