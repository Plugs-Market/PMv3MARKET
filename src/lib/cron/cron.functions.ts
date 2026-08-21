import { createServerFn } from "@tanstack/react-start";

export const adminCronAction = createServerFn({ method: "POST" })
  .inputValidator((input: { action: string; token?: string | null }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { requireAdmin } = await import("@/lib/server/session.server");
    try {
      await requireAdmin(data.token ?? undefined);
    } catch {
      return { ok: false, error: "Non autorisé" };
    }
    const { listCronJobs, ensureCronJobs } = await import("@/lib/cron/cron.server");
    if (data.action === "repair") return ensureCronJobs({ force: true });
    return listCronJobs();
  });
