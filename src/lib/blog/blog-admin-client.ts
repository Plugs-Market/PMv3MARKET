import { adminBlogAction } from "./blog-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-blog", { body })`.
 */
export async function adminBlogInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminBlogAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
