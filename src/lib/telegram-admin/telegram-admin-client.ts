import { telegramAdminAction } from "./telegram-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/** Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-telegram", { body })`. */
export async function telegramInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    return { data: await telegramAdminAction({ data: opts.body }), error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}

/** Envoi multipart (images / médias) vers la route d'upload admin Telegram. */
export async function telegramUpload(formData: FormData): Promise<Response> {
  return fetch("/api/public/telegram-admin-upload", { method: "POST", body: formData });
}
