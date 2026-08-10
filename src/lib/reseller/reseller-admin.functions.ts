import { createServerFn } from "@tanstack/react-start";

export const getAdminResellerKeys = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { listAdminResellerKeys } = await import("./reseller-admin.server");
    return listAdminResellerKeys(data.sessionToken);
  });

export const archiveAdminResellerItem = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; scope: "sale" | "purchase"; ref: string; archived: boolean }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { setAdminResellerArchive } = await import("./reseller-admin.server");
    return setAdminResellerArchive(data.sessionToken, data.scope, data.ref, data.archived);
  });

export const getAdminResellerSales = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; archived: boolean }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { listAdminResellerSales } = await import("./reseller-admin.server");
    return listAdminResellerSales(data.sessionToken, data.archived);
  });

export const getAdminResellerPurchases = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; archived: boolean }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { listAdminResellerPurchases } = await import("./reseller-admin.server");
    return listAdminResellerPurchases(data.sessionToken, data.archived);
  });

export const getAdminResellerTransactions = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { listAdminResellerTransactions } = await import("./reseller-admin.server");
    return listAdminResellerTransactions(data.sessionToken);
  });

export const createAdminResellerApiKey = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; payload: Record<string, unknown> }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { createAdminResellerKey } = await import("./reseller-admin.server");
    return createAdminResellerKey(data.sessionToken, data.payload);
  });

export const updateAdminResellerApiKey = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; payload: Record<string, unknown> }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { updateAdminResellerKey } = await import("./reseller-admin.server");
    return updateAdminResellerKey(data.sessionToken, data.payload);
  });

export const deleteAdminResellerApiKey = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; id: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { deleteAdminResellerKey } = await import("./reseller-admin.server");
    return deleteAdminResellerKey(data.sessionToken, data.id);
  });

export const forwardAdminResellerOrderFn = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; orderId: string; sourceId: string | null }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { forwardAdminResellerOrder } = await import("./reseller-admin.server");
    return forwardAdminResellerOrder(data.sessionToken, data.orderId, data.sourceId);
  });

export const setAdminResellerSaleTrackingFn = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; saleId: string; trackingNumber?: unknown; trackingMessage?: unknown }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { setAdminResellerSaleTracking } = await import("./reseller-admin.server");
    return setAdminResellerSaleTracking(data.sessionToken, data.saleId, data.trackingNumber, data.trackingMessage);
  });

export const syncAdminResellerTrackingFn = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; orderId: string; sourceId: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { syncAdminResellerForwardTracking } = await import("./reseller-admin.server");
    return syncAdminResellerForwardTracking(data.sessionToken, data.orderId, data.sourceId);
  });

export const sendAdminResellerTrackingToTicketFn = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; orderId: string; sourceId: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { sendAdminResellerTrackingToTicket } = await import("./reseller-admin.server");
    return sendAdminResellerTrackingToTicket(data.sessionToken, data.orderId, data.sourceId);
  });
