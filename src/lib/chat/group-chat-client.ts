/**
 * Adaptateur client : conserve la signature historique
 * `invoke("group-chat", { body })` en routant vers la server function TanStack.
 */
import { chatAction } from "./group-chat.functions";

type Body = Record<string, any>;

export async function invokeGroupChat(opts: { body: Body }): Promise<{ data: any; error: { message: string } | null }> {
  try {
    const data = await chatAction({ data: opts.body || {} });
    return { data, error: null };
  } catch (e) {
    return { data: { success: false, error: (e as Error).message }, error: null };
  }
}

/** Upload multipart (images legacy / message vocal). */
export async function uploadChatMedia(params: {
  sessionToken?: string | null;
  tgInitData?: string | null;
  voice?: File | Blob | null;
  images?: File[];
}): Promise<any> {
  const form = new FormData();
  if (params.sessionToken) form.append("session_token", params.sessionToken);
  if (params.tgInitData) form.append("tg_init_data", params.tgInitData);
  if (params.voice) form.append("voice", params.voice, (params.voice as File).name || "voice.webm");
  (params.images || []).forEach((f) => form.append("images", f, f.name));
  const res = await fetch("/api/public/chat-upload", { method: "POST", body: form });
  return res.json();
}
