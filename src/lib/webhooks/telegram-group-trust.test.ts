import { describe, expect, it, vi } from "vitest";
import { ensureShopGroupTrusted, groupCommandName, SHOP_GROUP_COMMANDS } from "./telegram-group-trust.server";

function fakeDb(opts: { approved?: boolean | null; admin?: boolean; noColumn?: boolean }) {
  const updates: any[] = [];
  const db = {
    updates,
    from(table: string) {
      const q: any = {
        _table: table,
        select() { return q; },
        eq() { return q; },
        limit() { return Promise.resolve({ data: opts.admin ? [{ id: "a" }] : [], error: null }); },
        maybeSingle() {
          if (opts.noColumn) return Promise.resolve({ data: null, error: { message: "column does not exist" } });
          return Promise.resolve({ data: opts.approved == null ? null : { shop_approved: opts.approved }, error: null });
        },
        update(v: any) { updates.push({ table, v }); return { eq: () => Promise.resolve({ error: null }) }; },
      };
      return q;
    },
  };
  return db;
}

describe("groupCommandName", () => {
  it("lit la commande avec ou sans @bot", () => {
    expect(groupCommandName("!giftpoints 100")).toBe("giftpoints");
    expect(groupCommandName("  !BAN@monbot 12")).toBe("ban");
    expect(groupCommandName("!user")).toBe("user");
    expect(groupCommandName("bonjour !ban")).toBeNull();
    expect(groupCommandName("!ban123")).toBeNull();
  });
  it("couvre les commandes qui touchent à la boutique", () => {
    for (const c of ["giftpoints", "ban", "unban", "user", "purge", "adminadd"]) expect(SHOP_GROUP_COMMANDS.has(c)).toBe(true);
  });
});

describe("ensureShopGroupTrusted", () => {
  it("accepte un groupe approuvé", async () => {
    expect(await ensureShopGroupTrusted(fakeDb({ approved: true }), 1, 2)).toBe(true);
  });
  it("refuse un groupe inconnu ou non approuvé pour un simple administrateur du groupe", async () => {
    expect(await ensureShopGroupTrusted(fakeDb({ approved: false }), 1, 2)).toBe(false);
    expect(await ensureShopGroupTrusted(fakeDb({ approved: null }), 1, 2)).toBe(false);
    expect(await ensureShopGroupTrusted(fakeDb({ noColumn: true }), 1, 2)).toBe(false);
  });
  it("un administrateur de la boutique approuve le groupe", async () => {
    const db = fakeDb({ approved: false, admin: true });
    expect(await ensureShopGroupTrusted(db, 1, 2)).toBe(true);
    expect(db.updates).toEqual([{ table: "telegram_groups", v: { shop_approved: true } }]);
  });
  it("sans expéditeur (canal) : refus si non approuvé", async () => {
    expect(await ensureShopGroupTrusted(fakeDb({ approved: false, admin: true }), 1, 0)).toBe(false);
  });
});
void vi;
