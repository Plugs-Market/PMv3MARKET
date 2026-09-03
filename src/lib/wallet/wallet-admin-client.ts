import { btcWalletAction, ethWalletAction, ltcWalletAction, tonWalletAction } from "./wallet-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

async function run(fn: (opts: { data: any }) => Promise<any>, body: Record<string, any>): Promise<InvokeResult> {
  try {
    return { data: await fn({ data: body }), error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}

/** Adaptateurs compatibles avec l'ancien `supabase.functions.invoke("admin-*-wallet", { body })`. */
export const btcWalletInvoke = (opts: { body: Record<string, any> }) => run(btcWalletAction, opts.body);
export const ethWalletInvoke = (opts: { body: Record<string, any> }) => run(ethWalletAction, opts.body);
export const ltcWalletInvoke = (opts: { body: Record<string, any> }) => run(ltcWalletAction, opts.body);
export const tonWalletInvoke = (opts: { body: Record<string, any> }) => run(tonWalletAction, opts.body);
