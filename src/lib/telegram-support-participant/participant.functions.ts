import { createServerFn } from "@tanstack/react-start";

type Base = { token: string };

export const tgSupportMyConversations = createServerFn({ method: "POST" })
  .inputValidator((d: Base) => d)
  .handler(async ({ data }) => {
    const m = await import("./participant.server");
    try { return await m.myConversations(data.token); } catch (e) { return { success: false, error: (e as Error).message, conversations: [], unread_total: 0 }; }
  });

export const tgSupportMessages = createServerFn({ method: "POST" })
  .inputValidator((d: Base & { conversation_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./participant.server");
    try { return await m.conversationMessages(data.token, String(data.conversation_id || "")); } catch (e) { return { success: false, error: (e as Error).message }; }
  });

export const tgSupportSend = createServerFn({ method: "POST" })
  .inputValidator((d: Base & { conversation_id: string; text: string; reply_to_message_id?: number | null; reply_to_text?: string; reply_to_author?: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./participant.server");
    const { token, ...rest } = data;
    try { return await m.conversationSend(token, { ...rest, conversation_id: String(rest.conversation_id || ""), text: String(rest.text || "").slice(0, 4000) }); } catch (e) { return { success: false, error: (e as Error).message }; }
  });

export const tgSupportSendMedia = createServerFn({ method: "POST" })
  .inputValidator((d: Base & { conversation_id: string; file_base64: string; mime?: string; file_name?: string; caption?: string; kind?: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./participant.server");
    const { token, ...rest } = data;
    try { return await m.conversationSendMedia(token, { ...rest, conversation_id: String(rest.conversation_id || "") }); } catch (e) { return { success: false, error: (e as Error).message }; }
  });

export const tgSupportMedia = createServerFn({ method: "POST" })
  .inputValidator((d: Base & { conversation_id: string; message_id: string }) => d)
  .handler(async ({ data }) => {
    const m = await import("./participant.server");
    try { return await m.conversationMedia(data.token, String(data.conversation_id), String(data.message_id)); } catch (e) { return { success: false, error: (e as Error).message }; }
  });
