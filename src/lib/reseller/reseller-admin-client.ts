// Adaptateur : route les anciennes actions `admin-reseller` vers les
// server functions TanStack.
import {
  archiveAdminResellerItem,
  createAdminResellerApiKey,
  deleteAdminResellerApiKey,
  forwardAdminResellerOrderFn,
  getAdminResellerKeys,
  getAdminResellerPurchases,
  getAdminResellerSales,
  getAdminResellerTransactions,
  sendAdminResellerTrackingToTicketFn,
  setAdminResellerSaleTrackingFn,
  syncAdminResellerTrackingFn,
  updateAdminResellerApiKey,
} from "./reseller-admin.functions";

const token = () => (typeof window === "undefined" ? null : localStorage.getItem("plugs_market_token"));

export async function resellerAdminInvoke(action: string, payload: Record<string, any> = {}): Promise<any> {
  const sessionToken = token();
  switch (action) {
    case "list":
      return getAdminResellerKeys({ data: { sessionToken } });
    case "create":
      return createAdminResellerApiKey({ data: { sessionToken, payload } });
    case "update":
      return updateAdminResellerApiKey({ data: { sessionToken, payload } });
    case "delete":
      return deleteAdminResellerApiKey({ data: { sessionToken, id: String(payload.id || "") } });
    case "archive_item":
    case "unarchive_item":
      return archiveAdminResellerItem({
        data: {
          sessionToken,
          scope: payload.scope === "purchase" ? "purchase" : "sale",
          ref: String(payload.ref || ""),
          archived: action === "archive_item",
        },
      });
    case "list_sales":
      return getAdminResellerSales({ data: { sessionToken, archived: !!payload.archived } });
    case "list_purchases":
      return getAdminResellerPurchases({ data: { sessionToken, archived: !!payload.archived } });
    case "list_transactions":
      return getAdminResellerTransactions({ data: { sessionToken } });
    case "forward_order":
      return forwardAdminResellerOrderFn({
        data: { sessionToken, orderId: String(payload.order_id || ""), sourceId: payload.source_id ?? null },
      });
    case "set_sale_tracking":
      return setAdminResellerSaleTrackingFn({
        data: {
          sessionToken,
          saleId: String(payload.sale_id || ""),
          trackingNumber: payload.tracking_number,
          trackingMessage: payload.tracking_message,
        },
      });
    case "sync_forward_tracking":
      return syncAdminResellerTrackingFn({
        data: { sessionToken, orderId: String(payload.order_id || ""), sourceId: String(payload.source_id || "") },
      });
    case "send_tracking_to_ticket":
      return sendAdminResellerTrackingToTicketFn({
        data: { sessionToken, orderId: String(payload.order_id || ""), sourceId: String(payload.source_id || "") },
      });
    default:
      throw new Error("Action inconnue");
  }
}
