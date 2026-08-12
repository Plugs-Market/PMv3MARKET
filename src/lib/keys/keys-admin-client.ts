import { keysAction } from "./keys-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/** Appel des actions Keys Storage (même contrat que shopInvoke). */
export async function keysInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await keysAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
