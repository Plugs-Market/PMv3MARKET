import { createServerFn } from "@tanstack/react-start";

export const adminBackupAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleBackupAction } = await import("./backup.server");
    return handleBackupAction(data);
  });
