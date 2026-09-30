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

// 4.110.0 — objets propres aux tables : index, règles d'accès (RLS), fonctions, déclencheurs.
const OBJ_SQL = `
select coalesce(json_agg(o order by o.k, o.t, o.n), '[]'::json) from (
  select 'function' as k, null::text as t,
         p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as n,
         pg_get_functiondef(p.oid) as d,
         case when p.proacl is null then array['PUBLIC']
              else array(select case when a.grantee = 0 then 'PUBLIC' else quote_ident(r.rolname) end
                         from aclexplode(p.proacl) a left join pg_roles r on r.oid = a.grantee
                         where a.privilege_type = 'EXECUTE') end as g
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace and s.nspname = 'public'
  where p.prokind in ('f','p') and not exists (select 1 from pg_depend e where e.objid = p.oid and e.deptype = 'e')
  union all
  select 'index', t.relname, i.relname,
         regexp_replace(pg_get_indexdef(x.indexrelid), '^CREATE (UNIQUE )?INDEX ', 'CREATE \\1INDEX IF NOT EXISTS '), null
  from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class t on t.oid = x.indrelid
  join pg_namespace s on s.oid = t.relnamespace and s.nspname = 'public'
  where not x.indisprimary
  union all
  select 'rls', c.relname, c.relname, format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', c.relname), null
  from pg_class c join pg_namespace s on s.oid = c.relnamespace and s.nspname = 'public'
  where c.relkind in ('r','p') and c.relrowsecurity
  union all
  select 'policy', p.tablename, p.policyname,
         format('CREATE POLICY %I ON public.%I AS %s FOR %s TO %s', p.policyname, p.tablename, p.permissive, p.cmd,
                (select string_agg(case when r = 'public' then 'PUBLIC' else quote_ident(r) end, ', ') from unnest(p.roles) r))
         || coalesce(' USING (' || p.qual || ')', '') || coalesce(' WITH CHECK (' || p.with_check || ')', ''), null
  from pg_policies p where p.schemaname = 'public'
  union all
  select 'trigger', c.relname, tg.tgname, pg_get_triggerdef(tg.oid), null
  from pg_trigger tg join pg_class c on c.oid = tg.tgrelid
  join pg_namespace s on s.oid = c.relnamespace and s.nspname = 'public'
  where not tg.tgisinternal
) o;`;
const objOut = spawnSync("psql", ["-At", "-c", OBJ_SQL], { encoding: "utf8" });
if (objOut.status !== 0) throw new Error(objOut.stderr);
const objs = JSON.parse(objOut.stdout.trim()) as Array<{ k: string; t: string | null; n: string; d: string; g: string[] | null }>;
const objLines = objs.map((o) => "  " + JSON.stringify(o.g ? o : { k: o.k, t: o.t, n: o.n, d: o.d }));
writeFileSync("src/lib/kit-schema-objects.json", `{"format": 1, "objects": [\n${objLines.join(",\n")}\n]}\n`);
const count = (k: string) => objs.filter((o) => o.k === k).length;
console.log(`objets : ${count("function")} fonctions, ${count("index")} index, ${count("policy")} règles, ${count("trigger")} déclencheurs, ${count("rls")} RLS`);
