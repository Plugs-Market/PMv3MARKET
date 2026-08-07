import { mcpConfigAction } from "./mcp-config.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/** Adaptateur compatible avec l'ancien `supabase.functions.invoke("mcp-config", { body })`. */
export async function mcpConfigInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await mcpConfigAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
