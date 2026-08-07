import { adminMediaAction } from "./media-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-media", { body })`.
 */
export async function adminMediaInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminMediaAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
