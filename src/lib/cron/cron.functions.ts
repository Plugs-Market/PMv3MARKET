import { createServerFn } from "@tanstack/react-start";

export const adminCronAction = createServerFn({ method: "POST" })
  .inputValidator((input: { action: string; token?: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { listCronJobs, ensureCronJobs } = await import("@/lib/cron/cron.server");
    if (data.action === "repair") return ensureCronJobs({ force: true });
    return listCronJobs();
  });
