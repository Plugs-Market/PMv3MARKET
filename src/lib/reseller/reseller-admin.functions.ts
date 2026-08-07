import { createServerFn } from "@tanstack/react-start";
import {
  listAdminResellerKeys,
  setAdminResellerArchive,
  listAdminResellerSales,
  listAdminResellerPurchases,
  listAdminResellerTransactions,
} from "./reseller-admin.server";

export const getAdminResellerKeys = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null }) => input)
  .handler(({ data }) => listAdminResellerKeys(data.sessionToken));

export const archiveAdminResellerItem = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; scope: "sale" | "purchase"; ref: string; archived: boolean }) => input)
  .handler(({ data }) => setAdminResellerArchive(data.sessionToken, data.scope, data.ref, data.archived));

export const getAdminResellerSales = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; archived: boolean }) => input)
  .handler(({ data }) => listAdminResellerSales(data.sessionToken, data.archived));

export const getAdminResellerPurchases = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; archived: boolean }) => input)
  .handler(({ data }) => listAdminResellerPurchases(data.sessionToken, data.archived));

export const getAdminResellerTransactions = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null }) => input)
  .handler(({ data }) => listAdminResellerTransactions(data.sessionToken));
