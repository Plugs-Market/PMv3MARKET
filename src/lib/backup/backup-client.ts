import { adminBackupAction } from "./backup.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-backup", { body })`.
 */
export async function adminBackupInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminBackupAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
