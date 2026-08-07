import {
  adminBitrefillAction,
  adminKinguinAction,
  adminCbdeauAction,
  adminRotateEncryptionAction,
} from "./commerce-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

async function run(fn: (opts: { data: Record<string, any> }) => Promise<any>, body: Record<string, any>): Promise<InvokeResult> {
  try {
    const data = await fn({ data: body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}

/** Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-bitrefill", { body })`. */
export const bitrefillAdminInvoke = (opts: { body: Record<string, any> }) => run(adminBitrefillAction as any, opts.body);

/** Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-kinguin", { body })`. */
export const kinguinAdminInvoke = (opts: { body: Record<string, any> }) => run(adminKinguinAction as any, opts.body);

/** Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-cbdeau", { body })`. */
export const cbdeauAdminInvoke = (opts: { body: Record<string, any> }) => run(adminCbdeauAction as any, opts.body);

/** Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-rotate-encryption", { body })`. */
export const rotateEncryptionInvoke = (opts: { body: Record<string, any> }) => run(adminRotateEncryptionAction as any, opts.body);
