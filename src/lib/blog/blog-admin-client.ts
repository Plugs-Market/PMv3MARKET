import { adminBlogAction } from "./blog-admin.functions";
import { adminBlogInvoke } from "@/lib/blog/blog-admin-client";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `adminBlogInvoke({ body })`.
 */
export async function adminBlogInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminBlogAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
