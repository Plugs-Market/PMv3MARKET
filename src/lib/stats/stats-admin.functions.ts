import { createServerFn } from "@tanstack/react-start";

export const adminStatsAction = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { getAdminStats } = await import("./stats-admin.server");
    return getAdminStats(data.sessionToken);
  });
