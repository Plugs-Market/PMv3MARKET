import { createServerFn } from "@tanstack/react-start";

export const getAdminResellerKeys = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null }) => input)
  .handler(async ({ data }) => {
    const { listAdminResellerKeys } = await import("./reseller-admin.server");
    return listAdminResellerKeys(data.sessionToken);
  });

export const archiveAdminResellerItem = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; scope: "sale" | "purchase"; ref: string; archived: boolean }) => input)
  .handler(async ({ data }) => {
    const { setAdminResellerArchive } = await import("./reseller-admin.server");
    return setAdminResellerArchive(data.sessionToken, data.scope, data.ref, data.archived);
  });

export const getAdminResellerSales = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; archived: boolean }) => input)
  .handler(async ({ data }) => {
    const { listAdminResellerSales } = await import("./reseller-admin.server");
    return listAdminResellerSales(data.sessionToken, data.archived);
  });

export const getAdminResellerPurchases = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; archived: boolean }) => input)
  .handler(async ({ data }) => {
    const { listAdminResellerPurchases } = await import("./reseller-admin.server");
    return listAdminResellerPurchases(data.sessionToken, data.archived);
  });

export const getAdminResellerTransactions = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null }) => input)
  .handler(async ({ data }) => {
    const { listAdminResellerTransactions } = await import("./reseller-admin.server");
    return listAdminResellerTransactions(data.sessionToken);
  });
