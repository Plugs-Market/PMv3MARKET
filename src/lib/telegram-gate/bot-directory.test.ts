import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/telegram-token-crypto.server", () => ({
  tryDecryptTelegramToken: async (v: string) => (v ? `${v.replace("enc-", "")}:SECRET` : null),
}));

import { botsStarted, resetLiveChatCache } from "./bot-directory.server";

/** Base simulée : une ligne par table, filtres ignorés. */
function fakeDb(rows: Record<string, any>) {
  return {
    from(table: string) {
      const b: any = {
        select: () => b, eq: () => b, is: () => b, lt: () => b, not: () => b, order: () => b, limit: () => b,
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
        then: (ok: any) => ok({ data: Array.isArray(rows[table]) ? rows[table] : [], error: null }),
      };
      return b;
    },
  };
}

const config = {
  bot_username: "main_bot",
  bot_token_encrypted: "enc-111",
  backup_bot_token_encrypted: "enc-222",
  announcements_token: "enc-333",
  announcements_username: "annonces_bot",
};

function telegram(chats: Record<string, "ok" | "missing" | "down" | "blocked" | "flood">) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    const bot = /bot(\d+):/.exec(url)?.[1] ?? "";
    const state = chats[bot] ?? "ok";
    if (state === "down") throw new Error("réseau");
    if (url.includes("/getMe")) return new Response(JSON.stringify({ ok: true, result: { username: `bot${bot}` } }));
    if (state === "blocked") return new Response(JSON.stringify({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }));
    if (state === "flood") return new Response(JSON.stringify({ ok: false, error_code: 429, description: "Too Many Requests: retry after 3" }));
    return new Response(
      JSON.stringify(state === "ok" ? { ok: true, result: { id: 1 } } : { ok: false, error_code: 400, description: "Bad Request: chat not found" }),
    );
  });
}

describe("botsStarted (4.148.2) : drapeaux confirmés par Telegram", () => {
  afterEach(() => {
    resetLiveChatCache();
    vi.restoreAllMocks();
  });

  it("drapeau importé (PMV2) mais aucune conversation avec ce bot : non démarré", async () => {
    telegram({ "111": "ok", "222": "missing" });
    const db = fakeDb({ telegram_config: config, telegram_interactions: { used_main_bot: true, used_backup_bot: true, used_announcements_bot: false, started_bot_keys: [] } });
    expect(await botsStarted(db, 42, ["main", "backup"])).toEqual({ main: true, backup: false });
  });

  it("Telegram injoignable : le drapeau compte", async () => {
    telegram({ "222": "down" });
    const db = fakeDb({ telegram_config: config, telegram_interactions: { used_main_bot: true, used_backup_bot: true, started_bot_keys: [] } });
    expect(await botsStarted(db, 42, ["backup"])).toEqual({ backup: true });
  });

  it("sans drapeau : jamais validé par getChat seul (bot croisé dans un groupe)", async () => {
    const f = telegram({ "333": "ok" });
    const db = fakeDb({ telegram_config: config, telegram_interactions: { used_main_bot: true, used_backup_bot: false, used_announcements_bot: false, started_bot_keys: [] } });
    expect(await botsStarted(db, 42, ["announcements"])).toEqual({ announcements: false });
    expect(f).not.toHaveBeenCalled();
  });

  it("bot bloqué (403) : non démarré ; limite Telegram (429) : drapeau gardé", async () => {
    telegram({ "111": "blocked", "222": "flood" });
    const db = fakeDb({ telegram_config: config, telegram_interactions: { used_main_bot: true, used_backup_bot: true, started_bot_keys: [] } });
    expect(await botsStarted(db, 42, ["main", "backup"])).toEqual({ main: false, backup: true });
  });

  it("« ok » gardé 10 min ; « non » redemandé à chaque fois (un démarrage compte tout de suite)", async () => {
    const f = telegram({ "111": "ok", "222": "missing" });
    const db = fakeDb({ telegram_config: config, telegram_interactions: { used_main_bot: true, used_backup_bot: true, started_bot_keys: [] } });
    await botsStarted(db, 42, ["main", "backup"]);
    const getChats = () => f.mock.calls.filter((c) => String(c[0]).includes("/getChat")).map((c) => /bot(\d+):/.exec(String(c[0]))![1]);
    expect(getChats()).toEqual(["111", "222"]);
    await botsStarted(db, 42, ["main", "backup"]);
    expect(getChats()).toEqual(["111", "222", "222"]);
  });

  it("aucun appel getMe pour le contrôle (jetons seuls)", async () => {
    const f = telegram({ "222": "ok" });
    const db = fakeDb({ telegram_config: config, telegram_interactions: { used_backup_bot: true, started_bot_keys: [] } });
    await botsStarted(db, 42, ["backup"]);
    expect(f.mock.calls.some((c) => String(c[0]).includes("/getMe"))).toBe(false);
  });
});
