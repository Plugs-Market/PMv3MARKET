/**
 * 4.109.0 — Génère src/lib/kit-schema-expected.json depuis la base de la
 * boutique principale (empreinte de référence des tables/colonnes publiques).
 * Usage : bun scripts/kit-schema-snapshot.ts
 */
import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const SQL = `
select coalesce(json_agg(r order by r.t, r.o), '[]'::json) from (
  select c.relname as t, a.attname as c, a.attnum as o,
         format_type(a.atttypid, a.atttypmod) as ty,
         not a.attnotnull as n,
         pg_get_expr(d.adbin, d.adrelid) as df,
         a.attidentity <> '' as idn,
         exists (select 1 from pg_index i where i.indrelid = c.oid and i.indisprimary and a.attnum = any(i.indkey)) as pk
  from pg_class c
  join pg_namespace s on s.oid = c.relnamespace and s.nspname = 'public'
  join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
  where c.relkind in ('r','p')
) r;`;

const out = spawnSync("psql", ["-At", "-c", SQL], { encoding: "utf8" });
if (out.status !== 0) throw new Error(out.stderr);
const rows = JSON.parse(out.stdout.trim()) as Array<{ t: string; c: string; ty: string; n: boolean; df: string | null; idn: boolean; pk: boolean }>;
const tables: Record<string, { name: string; type: string; nullable: boolean; default: string | null; identity: boolean; pk: boolean }[]> = {};
for (const r of rows) {
  (tables[r.t] ??= []).push({ name: r.c, type: r.ty, nullable: r.n, default: r.df, identity: r.idn, pk: r.pk });
}
// Une ligne par table : fichier compact et diff lisible.
const lines = Object.keys(tables).sort().map((t) => `  ${JSON.stringify(t)}: ${JSON.stringify(tables[t])}`);
writeFileSync("src/lib/kit-schema-expected.json", `{"format": 1, "tables": {\n${lines.join(",\n")}\n}}\n`);
console.log(`empreinte : ${Object.keys(tables).length} tables, ${rows.length} colonnes`);
