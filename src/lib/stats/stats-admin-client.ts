import { adminStatsAction } from "./stats-admin.functions";
import { adminWidgetOrderAction } from "./widget-order.functions";
import { adminIpLookup } from "./ip-lookup.functions";

type InvokeResult = { data: any; error: { message: string } | null };

export async function adminStatsInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminStatsAction({ data: { sessionToken: String(opts.body?.session_token || "") } });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}

export async function adminWidgetOrderInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminWidgetOrderAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}

export async function ipLookupInvoke(sessionToken: string, ip: string): Promise<any> {
  try {
    return await adminIpLookup({ data: { sessionToken, ip } });
  } catch (e: any) {
    return { success: false, message: e?.message || "Erreur" };
  }
}
