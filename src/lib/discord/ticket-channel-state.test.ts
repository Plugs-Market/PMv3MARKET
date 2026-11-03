import { describe, it, expect } from "vitest";
import { classifyChannelStatus, reconcileOpenTickets } from "./ticket-channel-state";

describe("ticket bloqué par un salon supprimé", () => {
  it("un salon introuvable (404) libère le ticket", async () => {
    const closed: string[] = [];
    const blocking = await reconcileOpenTickets(
      [{ id: "t1", channel_id: "c1" }],
      async () => 404,
      async (ids) => { closed.push(...ids); },
    );
    expect(blocking).toHaveLength(0);
    expect(closed).toEqual(["t1"]);
  });

  it("un salon existant (200) bloque toujours la création", async () => {
    const closed: string[] = [];
    const blocking = await reconcileOpenTickets(
      [{ id: "t1", channel_id: "c1" }],
      async () => 200,
      async (ids) => { closed.push(...ids); },
    );
    expect(blocking.map((t) => t.id)).toEqual(["t1"]);
    expect(closed).toEqual([]);
  });

  it("une réponse incertaine (403, 500, panne) garde le ticket ouvert", async () => {
    expect(classifyChannelStatus(403)).toBe("unknown");
    expect(classifyChannelStatus(500)).toBe("unknown");
    const blocking = await reconcileOpenTickets(
      [{ id: "t1", channel_id: "c1" }],
      async () => { throw new Error("network"); },
      async () => {},
    );
    expect(blocking).toHaveLength(1);
  });

  it("plusieurs anciennes lignes : seules les supprimées sont fermées", async () => {
    const closed: string[] = [];
    const blocking = await reconcileOpenTickets(
      [{ id: "a", channel_id: "gone" }, { id: "b", channel_id: "gone2" }],
      async () => 404,
      async (ids) => { closed.push(...ids); },
    );
    expect(blocking).toHaveLength(0);
    expect(closed).toEqual(["a", "b"]);
  });
});
