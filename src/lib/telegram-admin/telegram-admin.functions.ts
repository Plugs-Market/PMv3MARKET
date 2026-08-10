import { createServerFn } from "@tanstack/react-start";

export const telegramAdminAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }): Promise<any> => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleAdminTelegram } = await import("./telegram-admin.server");
    return (await handleAdminTelegram((data ?? {}) as Record<string, any>)) as any;
  });
