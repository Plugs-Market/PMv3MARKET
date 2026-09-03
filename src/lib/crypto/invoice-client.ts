import { supabase } from "@/integrations/supabase/client";

type InvoiceFn = "invoice-api" | "eth-invoice-api" | "ltc-invoice-api" | "ton-invoice-api";
type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `supabase.functions.invoke("<x>-invoice-api", { body })`.
 * Appelle désormais la route TanStack `/api/public/<x>-invoice-api`.
 * En cas d'échec réseau (route indisponible), repli sur l'ancienne fonction Cloud
 * pour ne perdre aucune facture en cours.
 */
export async function invoiceInvoke(
  fnName: InvoiceFn,
  opts: { body: Record<string, any> },
): Promise<InvokeResult> {
  try {
    const res = await fetch(`/api/public/${fnName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(opts.body ?? {}),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok && !json) {
      return { data: null, error: { message: `Erreur ${res.status}` } };
    }
    return { data: json, error: null };
  } catch {
    // Repli sur l'ancienne fonction Cloud.
    try {
      return (await supabase.functions.invoke(fnName, { body: opts.body })) as InvokeResult;
    } catch (e: any) {
      return { data: null, error: { message: e?.message || "Erreur réseau" } };
    }
  }
}

export function invoiceFnFor(method: string): InvoiceFn {
  if (method === "ltc") return "ltc-invoice-api";
  if (method === "eth") return "eth-invoice-api";
  if (method === "ton") return "ton-invoice-api";
  return "invoice-api";
}
