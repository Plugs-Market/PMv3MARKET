/** Signal "nouveau message" sans aucun contenu (ni texte ni identité). */
export function supportPingPayload() {
  return { t: Date.now() };
}
export async function pingSupportConversation(conversationId: string | null | undefined) {
  try {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key || !conversationId) return;
    const payload = supportPingPayload();
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [
        { topic: `tg-support:${conversationId}`, event: "ping", payload, private: false },
        { topic: "tg-support-inbox", event: "ping", payload, private: false },
      ] }),
    });
  } catch { /* le signal est facultatif */ }
}
