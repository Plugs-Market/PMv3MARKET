import { cartAction } from "./cart.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `invokeWithRetry("cart-api", { body })`.
 */
export async function cartInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await cartAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
