import { describe, it, expect } from "vitest";
import { supportPingPayload } from "./ping.server";
describe("ping support", () => {
  it("ne contient aucune donnée de message", () => {
    expect(Object.keys(supportPingPayload())).toEqual(["t"]);
  });
});
