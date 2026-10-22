import { describe, it, expect, vi } from "vitest";

const participantRow: { value: unknown } = { value: null };
const adminCalls: string[] = [];

vi.mock("@/integrations/supabase/client.server", () => {
  const chain: any = {
    select: () => chain, eq: () => chain,
    maybeSingle: async () => ({ data: participantRow.value }),
  };
  return { supabaseAdmin: { from: () => chain } };
});
vi.mock("@/lib/tickets/support-tickets.server", () => ({
  requireTicketUser: async () => ({ user: { id: "u1", username: "bob", grade: "membre" }, isAdmin: false }),
}));
vi.mock("@/lib/crypto/aes.server", () => ({ decryptAES: async (v: string) => v }));
vi.mock("@/lib/server/bridge-actor.server", () => ({ bridgeActorToken: () => "actor" }));
vi.mock("@/lib/telegram-admin/telegram-admin.server", () => ({
  handleAdminTelegram: async (b: any) => { adminCalls.push(b.action); return { success: true }; },
}));

import { conversationSend, conversationMessages } from "./participant.server";

describe("participants support Telegram", () => {
  it("un utilisateur non assigné ne peut ni lire ni envoyer", async () => {
    participantRow.value = null;
    adminCalls.length = 0;
    expect((await conversationSend("t", { conversation_id: "c1", text: "hi" })).success).toBe(false);
    expect((await conversationMessages("t", "c1")).success).toBe(false);
    expect(adminCalls).toEqual([]);
  });

  it("un utilisateur assigné peut envoyer en son nom", async () => {
    participantRow.value = { id: "p1" };
    adminCalls.length = 0;
    const r = await conversationSend("t", { conversation_id: "c1", text: "hi" });
    expect(r.success).toBe(true);
    expect(adminCalls).toEqual(["support_chat_send"]);
  });
});
