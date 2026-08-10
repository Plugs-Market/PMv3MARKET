import { createServerFn } from "@tanstack/react-start";

export const adminMediaAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleAdminMedia } = await import("./media-admin.server");
    return handleAdminMedia(data);
  });
