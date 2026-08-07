// Adaptateur : route les anciennes actions `admin-reseller-import` vers les
// server functions TanStack.
import {
  resellerCatalog,
  resellerImportProduct,
  resellerListImported,
  resellerSourceDelete,
  resellerSourceList,
  resellerSourceSave,
  resellerSyncPrices,
  resellerTestConnection,
  resellerUnlinkProduct,
  resellerVariantsAudit,
} from "./reseller-import.functions";

const token = () => (typeof window === "undefined" ? null : localStorage.getItem("plugs_market_token"));

export async function resellerImportInvoke(
  action: string,
  payload: Record<string, any> = {},
): Promise<any> {
  const sessionToken = token();
  switch (action) {
    case "source_list":
      return resellerSourceList({ data: { sessionToken } });
    case "source_save":
      return resellerSourceSave({ data: { sessionToken, payload } });
    case "source_delete":
      return resellerSourceDelete({ data: { sessionToken, id: String(payload.id || "") } });
    case "test_connection":
      return resellerTestConnection({ data: { sessionToken, id: String(payload.id || "") } });
    case "catalog":
      return resellerCatalog({ data: { sessionToken, sourceId: String(payload.source_id || "") } });
    case "import_product":
      return resellerImportProduct({ data: { sessionToken, payload } });
    case "variants_audit":
      return resellerVariantsAudit({
        data: { sessionToken, sourceId: payload.source_id ?? null, dryRun: true },
      });
    case "variants_repair":
      return resellerVariantsAudit({
        data: {
          sessionToken,
          sourceId: payload.source_id ?? null,
          dryRun: payload.dry_run === true,
          prune: payload.prune === true,
        },
      });
    case "sync_prices":
      return resellerSyncPrices({ data: { sessionToken, sourceId: payload.source_id ?? null } });
    case "list_imported":
      return resellerListImported({ data: { sessionToken } });
    case "unlink_product":
      return resellerUnlinkProduct({ data: { sessionToken, productId: String(payload.product_id || "") } });
    default:
      throw new Error("Action inconnue");
  }
}
