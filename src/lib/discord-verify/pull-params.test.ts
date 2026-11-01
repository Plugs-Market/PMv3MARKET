import { describe, expect, it } from "vitest";
import {
  nextPullWaitMs, parseRateLimit,
  isPullJobStale, normalizePullParams, presenceFromStatus, pullErrorLabel, remainingDelayMs,
} from "./pull-params";

describe("réglages Pull In envoyés par PMV2 KEY", () => {
  it("convertit le délai en secondes du panneau en millisecondes", () => {
    expect(normalizePullParams({ guild_id: "1", delay_seconds: 5 }).delayMs).toBe(5000);
  });
  it("borne le délai manuel entre 0,25 s et 60 s, 0 = automatique", () => {
    expect(normalizePullParams({ guild_id: "1", delay_ms: 100 }).delayMs).toBe(250);
    expect(normalizePullParams({ guild_id: "1", delay_ms: 0 }).delayMs).toBe(0);
    expect(normalizePullParams({ guild_id: "1", speed: "auto", delay_ms: 5000 }).delayMs).toBe(0);
    expect(normalizePullParams({ guild_id: "1", delay_ms: 120000 }).delayMs).toBe(60000);
  });
  it("traite la cible « absent » comme « missing »", () => {
    expect(normalizePullParams({ guild_id: "1", target: "absent" }).mode).toBe("missing");
    expect(normalizePullParams({ guild_id: "1", target: "all" }).mode).toBe("all");
  });
  it("ajoute les membres dans le serveur de destination choisi", () => {
    expect(normalizePullParams({ guild_id: "source", target_guild_id: "dest" }).guildId).toBe("dest");
    expect(normalizePullParams({ guild_id: "source" }).guildId).toBe("source");
  });
  it("fusionne role_id et role_ids sans doublon ni « none »", () => {
    expect(normalizePullParams({ guild_id: "1", role_id: "r1", role_ids: ["r1", "r2", "none"] }).roleIds).toEqual(["r1", "r2"]);
  });
});

describe("présence d'un membre", () => {
  it("n'est « absent » que si Discord répond 404", () => {
    expect(presenceFromStatus(404)).toBe("absent");
    expect(presenceFromStatus(200)).toBe("present");
    expect(presenceFromStatus(429)).toBe("unknown");
    expect(presenceFromStatus(null)).toBe("unknown");
  });
});

describe("délai anti-ban entre tranches", () => {
  it("attend le reste du délai depuis le dernier ajout", () => {
    const now = Date.parse("2026-11-01T12:00:03Z");
    expect(remainingDelayMs("2026-11-01T12:00:00Z", 5000, now)).toBe(2000);
    expect(remainingDelayMs("2026-11-01T11:59:00Z", 5000, now)).toBe(0);
  });
});

describe("tâche figée", () => {
  it("est interrompue après 2 minutes sans activité", () => {
    const now = Date.parse("2026-11-01T12:03:00Z");
    expect(isPullJobStale({ status: "running", last_progress_at: "2026-11-01T12:00:00Z" }, now)).toBe(true);
    expect(isPullJobStale({ status: "running", last_progress_at: "2026-11-01T12:02:00Z" }, now)).toBe(false);
    expect(isPullJobStale({ status: "done", last_progress_at: "2026-11-01T12:00:00Z" }, now)).toBe(false);
  });
});

describe("messages de refus Discord", () => {
  it("traduit le bannissement du serveur", () => {
    expect(pullErrorLabel(403, "The user is banned from this guild.")).toBe("Banni de ce serveur Discord");
  });
});

describe("vitesse automatique suivant le quota Discord", () => {
  const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });
  it("enchaîne sans attendre tant qu'il reste du quota", () => {
    expect(nextPullWaitMs(parseRateLimit(h({ "x-ratelimit-remaining": "3", "x-ratelimit-reset-after": "2" })), 0)).toBe(0);
  });
  it("attend la remise à zéro quand le quota est épuisé", () => {
    expect(nextPullWaitMs(parseRateLimit(h({ "x-ratelimit-remaining": "0", "x-ratelimit-reset-after": "1.5" })), 0)).toBe(1600);
  });
  it("respecte le retry_after d'un refus 429", () => {
    const rl = parseRateLimit(h({}), { retry_after: 2.2, global: false });
    expect(nextPullWaitMs(rl, 0)).toBe(2300);
    expect(parseRateLimit(h({}), { retry_after: 1, global: true }).global).toBe(true);
  });
});
