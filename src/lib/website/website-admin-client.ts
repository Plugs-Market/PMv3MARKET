import { adminWebsiteAction } from "./website-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/**
 * Adaptateur compatible avec l'ancien `supabase.functions.invoke("admin-website", { body })`.
 */
export async function adminWebsiteInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    const data = await adminWebsiteAction({ data: opts.body });
    return { data, error: null };
  } catch (e: any) {
    return { data: { success: false, error: e?.message || "Erreur" }, error: { message: e?.message || "Erreur" } };
  }
}

/** Upload multipart (bannière, vidéo, icône PWA, icône sociale) via la route TanStack. */
export async function adminWebsiteUpload(params: {
  action: string;
  sessionToken: string;
  file: File;
  label?: string;
}): Promise<any> {
  const form = new FormData();
  form.append("action", params.action);
  form.append("session_token", params.sessionToken);
  form.append("file", params.file);
  if (params.label) form.append("label", params.label);
  const res = await fetch("/api/public/website-upload", { method: "POST", body: form });
  return res.json();
}
