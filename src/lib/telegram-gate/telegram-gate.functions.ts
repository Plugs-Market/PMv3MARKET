import { createServerFn } from "@tanstack/react-start";

export const telegramGateAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }): Promise<any> => {
    const { handleTelegramGate } = await import("./telegram-gate.server");
    return (await handleTelegramGate((data ?? {}) as Record<string, any>)) as any;
  });

export const markTelegramWriteAccess = createServerFn({ method: "POST" })
  .inputValidator((input: { initData: string }) => ({ initData: String(input?.initData ?? "").slice(0, 8192) }))
  .handler(async ({ data }) => {
    const { markWriteAccess } = await import("./write-access.server");
    try {
      return await markWriteAccess(data.initData);
    } catch (e) {
      console.warn("[write-access]", String(e));
      return { ok: false };
    }
  });
