import { discordAdminAction } from "./discord-admin.functions";
import { discordInvoke } from "@/lib/discord/discord-admin-client";

type InvokeResult = { data: any; error: { message: string } | null };

/** Adaptateur compatible avec l'ancien `discordInvoke({ body })`. */
export async function discordInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    return { data: await discordAdminAction({ data: opts.body }), error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
