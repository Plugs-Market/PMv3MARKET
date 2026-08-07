import { discordAdminAction } from "./discord-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/** Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-discord", { body })`. */
export async function discordInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    return { data: await discordAdminAction({ data: opts.body }), error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
