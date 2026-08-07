import { resellerPayoutAction } from "./reseller-payout.functions";

const token = () => (typeof window === "undefined" ? null : localStorage.getItem("plugs_market_token"));

export async function resellerPayoutInvoke(action: string, payload: Record<string, any> = {}): Promise<any> {
  return resellerPayoutAction({ data: { body: { action, session_token: token(), ...payload } } });
}
