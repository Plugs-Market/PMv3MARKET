import { createServerFn } from "@tanstack/react-start";

export const adminUsersAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleAdminUsers } = await import("./users-admin.server");
    return handleAdminUsers(data);
  });
