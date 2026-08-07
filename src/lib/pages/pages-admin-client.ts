import { adminPagesAction } from "./pages-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-pages", { body })`.
 */
export async function adminPagesInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminPagesAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
