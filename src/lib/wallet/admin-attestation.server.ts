import bcrypt from "bcryptjs";

type Confirmation = { method: "webauthn"; role: "admin"; user_id: string; confirmed_at: number };
const trusted = new WeakMap<object, Confirmation>();
const withdrawals = new Set(["btc", "ltc", "eth", "ton"].map(c => `wallet.${c}.withdraw`));
export function validateAdminAttestation(value: unknown, now = Date.now() / 1000): Confirmation {
  const c = value as Partial<Confirmation> | null;
  if (!c || c.method !== "webauthn" || c.role !== "admin" || typeof c.user_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.user_id) ||
      !Number.isSafeInteger(c.confirmed_at) || typeof c.confirmed_at !== "number" ||
      now - c.confirmed_at > 120 || c.confirmed_at - now > 30) throw new Error("Confirmation administrateur invalide ou expirée");
  return { method: "webauthn", role: "admin", user_id: c.user_id, confirmed_at: c.confirmed_at };
}
/** Only invoked after HMAC verification, never from a browser server function. */
export function signedWalletParams(action: string, params: Record<string, unknown>) {
  const nested = params.payload && typeof params.payload === "object" ? params.payload as Record<string, unknown> : params;
  const { pmv2_admin_confirmation: confirmation, ...clean } = nested;
  const result = nested === params ? clean : { ...params, pmv2_admin_confirmation: undefined, payload: clean };
  if (withdrawals.has(action) && confirmation !== undefined) trusted.set(result, validateAdminAttestation(confirmation));
  return result;
}
export function transferAdminTrust(from: object, to: object) {
  const confirmation = trusted.get(from);
  if (confirmation) trusted.set(to, confirmation);
  return to;
}
export function trustedAdminConfirmation(body: object): Confirmation | null {
  const c = trusted.get(body);
  return c ? validateAdminAttestation(c) : null;
}
export async function verifyShopPassword(db: any, adminId: string, value: unknown) {
  if (typeof value !== "string" || !value) throw new Error("Mot de passe administrateur requis");
  const { data, error } = await db.from("app_users").select("password_hash").eq("id", adminId).maybeSingle();
  if (error || !data?.password_hash) throw new Error("Erreur de vérification du compte");
  const hash = String(data.password_hash).replace(/^\$2[ay]\$/, "$2b$");
  if (!await bcrypt.compare(value, hash)) throw new Error("Mot de passe incorrect");
}
export async function authorizeWalletWithdrawal(db: any, adminId: string, body: Record<string, unknown>) {
  const confirmation = trustedAdminConfirmation(body);
  if (confirmation) return { admin_user_id: confirmation.user_id, confirmed_by: "pmv2_admin" };
  if (body.pmv2_admin_confirmation !== undefined) throw new Error("Confirmation non vérifiée par le pont signé");
  await verifyShopPassword(db, adminId, body.admin_password ?? body.password);
  return { admin_user_id: adminId, confirmed_by: "shop_password" };
}