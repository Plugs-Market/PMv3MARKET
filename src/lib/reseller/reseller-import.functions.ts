import { createServerFn } from "@tanstack/react-start";

type Tok = { sessionToken?: string | null };

export const resellerSourceList = createServerFn({ method: "POST" })
  .inputValidator((input: Tok) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { sourceList } = await import("./reseller-import.server");
    return sourceList(data.sessionToken);
  });

export const resellerSourceSave = createServerFn({ method: "POST" })
  .inputValidator((input: Tok & { payload: Record<string, unknown> }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { sourceSave } = await import("./reseller-import.server");
    return sourceSave(data.sessionToken, data.payload as Record<string, any>);
  });

export const resellerSourceDelete = createServerFn({ method: "POST" })
  .inputValidator((input: Tok & { id: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { sourceDelete } = await import("./reseller-import.server");
    return sourceDelete(data.sessionToken, data.id);
  });

export const resellerTestConnection = createServerFn({ method: "POST" })
  .inputValidator((input: Tok & { id: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { testConnection } = await import("./reseller-import.server");
    return testConnection(data.sessionToken, data.id);
  });

export const resellerCatalog = createServerFn({ method: "POST" })
  .inputValidator((input: Tok & { sourceId: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { fetchCatalog } = await import("./reseller-import.server");
    return fetchCatalog(data.sessionToken, data.sourceId);
  });

export const resellerImportProduct = createServerFn({ method: "POST" })
  .inputValidator((input: Tok & { payload: Record<string, unknown> }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { importProduct } = await import("./reseller-import.server");
    return importProduct(data.sessionToken, data.payload as Record<string, any>);
  });

export const resellerVariantsAudit = createServerFn({ method: "POST" })
  .inputValidator((input: Tok & { sourceId?: string | null; dryRun: boolean; prune?: boolean }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { auditVariants } = await import("./reseller-import.server");
    return auditVariants(data.sessionToken, {
      sourceId: data.sourceId ?? null,
      dryRun: data.dryRun,
      prune: data.prune,
    });
  });

export const resellerSyncPrices = createServerFn({ method: "POST" })
  .inputValidator((input: Tok & { sourceId?: string | null }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { syncPrices } = await import("./reseller-import.server");
    return syncPrices(data.sessionToken, data.sourceId ?? null);
  });

export const resellerListImported = createServerFn({ method: "POST" })
  .inputValidator((input: Tok) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { listImported } = await import("./reseller-import.server");
    return listImported(data.sessionToken);
  });

export const resellerUnlinkProduct = createServerFn({ method: "POST" })
  .inputValidator((input: Tok & { productId: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { unlinkProduct } = await import("./reseller-import.server");
    return unlinkProduct(data.sessionToken, data.productId);
  });
