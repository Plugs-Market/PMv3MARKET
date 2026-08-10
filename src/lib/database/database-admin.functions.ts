import { createServerFn } from "@tanstack/react-start";

export const adminDatabaseAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleDatabaseAction } = await import("./database-admin.server");
    return handleDatabaseAction((data ?? {}) as Record<string, any>);
  });
