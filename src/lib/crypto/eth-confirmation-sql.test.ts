import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
const db = new PGlite();
const user = "00000000-0000-4000-8000-000000000001";
const invoice = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE app_users(id uuid PRIMARY KEY,balance_eur numeric DEFAULT 0);
    CREATE TABLE orders(id uuid PRIMARY KEY,status text);
    CREATE TABLE eth_invoices(id uuid PRIMARY KEY,user_id uuid,status text,txid text,confirmations integer,confirmed_at timestamptz,amount_eur numeric,credited_at timestamptz,pending_order_id uuid);
    INSERT INTO app_users VALUES ('${user}',0);`);
  // Use the actual existing credit function, not a JavaScript simulation.
  const original = readFileSync("drizzle/migrations/0021_recharge_credited_at_41010.sql", "utf8");
  await db.exec(original.slice(original.indexOf("CREATE OR REPLACE FUNCTION public.credit_recharge_invoice"), original.indexOf("-- Confirmation :")));
  const migration = readFileSync("drizzle/migrations/0040_eth_confirmation_race_guards.sql", "utf8");
  await db.exec(migration); await db.exec(migration); // Idempotent reapplication on isolated schema.
}, 30000);
afterAll(async () => { await db.close(); });
const create = async (n: number, status = "pending", order: string | null = null) => db.query("INSERT INTO eth_invoices(id,user_id,status,amount_eur,pending_order_id) VALUES($1,$2,$3,10,$4)", [invoice(n), user, status, order]);
const confirm = async (n: number) => {
  const r = await db.query<{ result: { result: string } }>("SELECT confirm_eth_invoice($1,'test-public-tx',1,10) AS result", [invoice(n)]);
  return r.rows[0].result.result;
};
it("confirmation double ne crédite qu’une fois", async () => {
  await create(10); expect(await confirm(10)).toBe("wallet_credited"); expect(await confirm(10)).toBe("already_confirmed");
  const r = await db.query<{ balance_eur: string }>("SELECT balance_eur FROM app_users WHERE id=$1", [user]); expect(Number(r.rows[0].balance_eur)).toBe(10);
});
it.each(["expired", "cancelled"])("confirmation gagnante ne régresse pas vers %s", async status => {
  const n = status === "expired" ? 11 : 12; await create(n); await confirm(n);
  await expect(db.query("UPDATE eth_invoices SET status=$1 WHERE id=$2", [status, invoice(n)])).rejects.toThrow("cannot_regress");
});
it.each(["expired", "cancelled"])("paiement tardif vérifié après %s reste compatible", async status => {
  const n = status === "expired" ? 13 : 14; await create(n, status); expect(await confirm(n)).toBe("wallet_credited");
});
it("deux factures d’une commande ne signalent pas deux nouveaux paiements", async () => {
  const order = invoice(100); await db.query("INSERT INTO orders VALUES($1,'en_attente')", [order]);
  await create(15, "pending", order); await create(16, "pending", order);
  expect(await confirm(15)).toBe("order_paid"); expect(await confirm(16)).toBe("order_already_paid");
});
it("crédit attribué ne peut être effacé", async () => {
  await expect(db.query("UPDATE eth_invoices SET credited_at=NULL WHERE id=$1", [invoice(10)])).rejects.toThrow("credit_immutable");
});