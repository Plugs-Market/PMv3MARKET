import { describe, expect, it } from "vitest";
import { recentWebhookError } from "./panel-bridge-actions.server";

describe("erreur du webhook Telegram", () => {
  const now = 1_800_000_000;
  it("erreur récente : signalée", () => {
    expect(recentWebhookError({ last_error_message: "Connection reset by peer", last_error_date: now - 60 }, now).current).toBe("Connection reset by peer");
  });
  it("erreur ancienne (avant le redéploiement) : rendue comme précédente", () => {
    const r = recentWebhookError({ last_error_message: "Connection reset by peer", last_error_date: now - 3600 }, now);
    expect(r.current).toBeNull();
    expect(r.previous).toBe("Connection reset by peer");
  });
  it("aucune erreur", () => {
    expect(recentWebhookError({}, now)).toEqual({ current: null, previous: null, date: null });
  });
});
