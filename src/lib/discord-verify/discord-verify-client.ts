import { discordVerifyAction } from "./discord-verify.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/** Adaptateur compatible avec l'ancien `supabase.functions.invoke("discord-verify", { body })`. */
export async function discordVerifyInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    return { data: await discordVerifyAction({ data: opts.body ?? {} }), error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
