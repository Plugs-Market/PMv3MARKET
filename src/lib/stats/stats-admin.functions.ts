import { createServerFn } from "@tanstack/react-start";

export const adminStatsAction = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string }) => input)
  .handler(async ({ data }) => {
    const { getAdminStats } = await import("./stats-admin.server");
    return getAdminStats(data.sessionToken);
  });
