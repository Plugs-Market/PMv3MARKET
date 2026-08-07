import { adminUsersAction } from "./users-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-users", { body })`.
 */
export async function adminUsersInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminUsersAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
