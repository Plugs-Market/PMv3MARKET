import { createServerFn } from "@tanstack/react-start";

export const adminWebsiteAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleAdminWebsite } = await import("./website-admin.server");
    return handleAdminWebsite(data);
  });
