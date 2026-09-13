import { adminSubdomainsAction } from "./subdomains.functions";

type InvokeResult = { data: any; error: { message: string } | null };

export async function adminSubdomainsInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminSubdomainsAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}
