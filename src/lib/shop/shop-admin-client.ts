import { shopAction } from "./shop-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-shop", { body })`.
 */
export async function shopInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await shopAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
