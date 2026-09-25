// Server-only. Moteur d'exécution des instructions du panel.
// Sécurité : rien hors de RESOURCES n'est atteignable, aucune requête libre,
// pagination plafonnée, écriture impossible sans filtre.
import { RESOURCES, decryptField, encryptField, type ResourceDef } from "@/lib/panel-data-schema.server";

type Where = { col: string; op: string; value?: unknown };
type Instruction = {
  op: string;
  resource: string;
  columns?: string[];
  where?: Where[];
  search?: string;
  searchColumns?: string[];
  order?: { col: string; asc?: boolean };
  page?: number;
  pageSize?: number;
  values?: Record<string, unknown>;
  deltas?: Record<string, number>;
  clamp?: string;
  // Identité Telegram lue et déchiffrée AVANT le clic (prévaut sur toute heuristique).
  reportContext?: {
    telegramId?: string | number | null;
    username?: string | null;
    firstName?: string | null;
    lastName?: string | null;
  } | null;
};

const MAX_PAGE_SIZE = 100;
const OPS = new Set(["eq", "neq", "in", "gt", "gte", "lt", "lte", "ilike", "is_null"]);

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

function resource(name: unknown): ResourceDef {
  const def = typeof name === "string" ? RESOURCES[name] : undefined;
  if (!def) throw new Error("unknown_resource");
  return def;
}

function applyWhere(query: any, def: ResourceDef, where: Where[] | undefined) {
  let q = query;
  for (const w of where ?? []) {
    if (!def.readable.includes(w.col) || !OPS.has(w.op)) throw new Error("invalid_filter");
    if (w.op === "is_null") q = q.is(w.col, null);
    else if (w.op === "in") q = q.in(w.col, Array.isArray(w.value) ? w.value.slice(0, 200) : []);
    else if (w.op === "ilike") q = q.ilike(w.col, "%" + String(w.value ?? "") + "%");
    else q = q.filter(w.col, w.op, w.value as never);
  }
  return q;
}

async function decorate(def: ResourceDef, rows: Record<string, unknown>[]) {
  const enc = def.encrypted ?? [];
  const withIcon = def.table === "categories";
  if (enc.length === 0 && !withIcon) return rows;
  return Promise.all(
    rows.map(async (row) => {
      const out = { ...row };
      for (const f of enc) if (f in out) out[f] = await decryptField(out[f]);
      if (withIcon) {
        const icon = String(out["icon"] ?? "").trim();
        const image = String(out["image_url"] ?? "").trim();
        out["icon_url"] = icon || image || null;
      }
      return out;
    }),
  );
}

async function prepareValues(def: ResourceDef, values: Record<string, unknown>, isInsert = false) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (!def.writable.includes(k)) throw new Error("column_not_writable:" + k);
    out[k] = (def.encrypted ?? []).includes(k) && v != null ? await encryptField(v) : v;
  }
  if (Object.keys(out).length === 0) throw new Error("no_values");
  // Colonnes obligatoires complétées côté application (ex. slug des packs).
  if (isInsert && def.defaults) Object.assign(out, await def.defaults(values));
  return out;
}

/** Tableau JSON garanti (texte JSON décodé, null → []). */
function toArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    try {
      const p = JSON.parse(v);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeSingleton(row: Record<string, unknown>) {
  const out = { ...row };
  if ("home_announcements" in out) out["home_announcements"] = toArray(out["home_announcements"]);
  if ("home_page_blocks" in out && typeof out["home_page_blocks"] === "string")
    out["home_page_blocks"] = toArray(out["home_page_blocks"]);
  return out;
}

export async function runInstruction(raw: unknown) {
  const ins = { ...((raw ?? {}) as Instruction) };
  const def = resource(ins.resource);
  const supabase = await db();

  // Ligne unique : un id étranger (UUID envoyé par le panel) provoquait
  // « invalid input syntax for type integer ». On cible toujours la vraie ligne.
  if (def.singleton) {
    if (ins.op === "delete") throw new Error("resource_not_deletable");
    const { data: row, error: rowErr } = await supabase
      .from(def.table).select("id").order("id").limit(1).maybeSingle();
    if (rowErr) throw new Error(rowErr.message);
    if (ins.op === "select") {
      ins.where = row ? [{ col: "id", op: "eq", value: row.id }] : [];
      ins.search = undefined;
      ins.page = 1;
    } else if (ins.op === "update" || ins.op === "insert") {
      const values = await prepareValues(def, ins.values ?? {});
      if ("home_announcements" in values) values["home_announcements"] = toArray(values["home_announcements"]);
      const res = row
        ? await supabase.from(def.table).update(values).eq("id", row.id)
        : await supabase.from(def.table).insert({ id: 1, ...values });
      if (res.error) throw new Error(res.error.message);
      try {
        const c = await import("@/lib/server-cache.server");
        c.invalidateCache("site:settings");
        c.invalidateCache("bridge:data");
      } catch { /* best-effort */ }
      // 4.94.8 : renvoie la ligne relue pour affichage immédiat côté panel.
      const { data: fresh } = await supabase
        .from(def.table).select(def.readable.join(", ")).eq("id", row?.id ?? 1).maybeSingle();
      return { affected: 1, row: fresh ? normalizeSingleton(fresh) : { id: row?.id ?? 1 } };
    }
  }

  if (ins.op === "select") {
    const cols = (ins.columns ?? def.readable).filter((c) => def.readable.includes(c));
    if (cols.length === 0) throw new Error("no_columns");
    const page = Math.max(1, Number(ins.page) || 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(ins.pageSize) || 25));
    let q = supabase.from(def.table).select(cols.join(", "), { count: "exact" });
    q = applyWhere(q, def, ins.where);
    const search = typeof ins.search === "string" ? ins.search.trim().replace(/[,%()]/g, "") : "";
    const searchCols = (
      ins.searchColumns ?? def.searchColumns ?? (def.searchColumn ? [def.searchColumn] : [])
    ).filter((c) => def.readable.includes(c) && !(def.encrypted ?? []).includes(c));
    if (search && searchCols.length === 1) q = q.ilike(searchCols[0]!, "%" + search + "%");
    else if (search && searchCols.length > 1)
      q = q.or(searchCols.map((c) => c + ".ilike.%" + search + "%").join(","));
    const order = ins.order && def.readable.includes(ins.order.col) ? ins.order : null;
    if (order) q = q.order(order.col, { ascending: order.asc === true });
    q = q.range((page - 1) * pageSize, page * pageSize - 1);
    const { data, count, error } = await q;
    if (error) throw new Error(error.message);
    let items = await decorate(def, (data ?? []) as Record<string, unknown>[]);
    if (def.singleton) items = items.map(normalizeSingleton);
    return { items, total: count ?? 0 };
  }

  if (ins.op === "insert") {
    const values = await prepareValues(def, ins.values ?? {}, true);
    // 4.95.0 — Liste noire PMv2 TOOLS : insert idempotent par chat_id (update si existant).
    if (ins.resource === "telegram_users") {
      const chatId = Number(values["chat_id"]);
      if (!Number.isFinite(chatId) || chatId === 0) throw new Error("invalid_chat_id");
      values["chat_id"] = chatId;
      const { data: existing, error: exErr } = await supabase
        .from(def.table).select("id").eq("chat_id", chatId).limit(1).maybeSingle();
      if (exErr) throw new Error(exErr.message);
      if (existing) {
        const { chat_id: _c, ...patch } = values;
        const { error } = await supabase.from(def.table).update(patch).eq("id", existing.id);
        if (error) throw new Error(error.message);
        return { affected: 1, row: { id: existing.id, updated: true } };
      }
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from(def.table)
        .insert({ first_seen_at: now, last_seen_at: now, message_count: 0, ...values })
        .select("id").maybeSingle();
      if (error) throw new Error(error.message);
      return { affected: 1, row: data ?? null };
    }
    const { data, error } = await supabase.from(def.table).insert(values).select("id").maybeSingle();
    if (error) throw new Error(error.message);
    return { affected: 1, row: data ?? null };
  }

  // Toute écriture ciblée exige un filtre : jamais d'update de masse.
  if (!ins.where || ins.where.length === 0) throw new Error("where_required");

  if (ins.op === "update") {
    const values = await prepareValues(def, ins.values ?? {});
    const { error, count } = await applyWhere(
      supabase.from(def.table).update(values, { count: "exact" }),
      def,
      ins.where,
    );
    if (error) throw new Error(error.message);
    // 4.96.0 — déban/ban manuel d'un compte suivi par la liste noire.
    if (ins.resource === "telegram_users") {
      const v0 = (ins.values ?? {}) as Record<string, unknown>;
      const f = ins.where.find((w) => w.col === "chat_id" && w.op === "eq");
      const ctxId = ins.reportContext?.telegramId;
      if (typeof v0["is_banned"] === "boolean" && (f || ctxId)) {
        const { trackManualBan } = await import("@/lib/pmv2-blacklist-sync.server");
        await trackManualBan(f?.value ?? ctxId, v0["is_banned"] === true, (v0["ban_reason"] as string | null) ?? null);
      }
      if (typeof v0["is_banned"] === "boolean") {
        try {
          const { wakeChatBanSync } = await import("@/lib/pmv2-chat-ban-sync.server");
          wakeChatBanSync(null);
        } catch { /* best-effort */ }
      }
    }
    // Rapport d'abus best-effort (jamais bloquant) si l'écriture touche is_banned.
    if (ins.resource === "users" || ins.resource === "telegram_users") {
      const v = (ins.values ?? {}) as Record<string, unknown>;
      if (typeof v["is_banned"] === "boolean" && v["ban_reason"] !== "Liste noire PMv2 TOOLS") {
        try {
          const idFilter = ins.where.find(
            (w) => (w.col === "id" || w.col === "chat_id") && w.op === "eq",
          );
          if (idFilter) {
            const mod = await import("@/lib/pmv2-ban-report.server");
            const opts = {
              banned: v["is_banned"] === true,
              reason: (v["ban_reason"] as string | null) ?? null,
              ban_until: (v["ban_until"] as string | null) ?? null,
            };
            // Un identifiant numérique est TOUJOURS Telegram, quelle que soit la ressource.
            // reportContext (identité capturée avant le clic) prévaut sur toute heuristique.
            const rawId = String(idFilter.value);
            if (/^-?\d{4,20}$/.test(rawId.trim()))
              await mod.reportTelegramBan(rawId, opts, ins.reportContext ?? null);
            else await mod.reportAppUserBan(rawId, opts, ins.reportContext ?? null);
          }
        } catch {
          /* silencieux */
        }
      }
    }
    return { affected: count ?? 1, row: null };
  }


  if (ins.op === "increment") {
    const deltas = ins.deltas ?? {};
    const cols = Object.keys(deltas);
    if (cols.length === 0) throw new Error("no_deltas");
    for (const c of cols) {
      if (!(def.incrementable ?? []).includes(c)) throw new Error("column_not_incrementable:" + c);
    }
    const { data: row, error: readErr } = await applyWhere(
      supabase.from(def.table).select(cols.join(", ")),
      def,
      ins.where,
    ).maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!row) throw new Error("row_not_found");
    const patch: Record<string, number> = {};
    for (const c of cols) {
      const next = Number((row as Record<string, unknown>)[c] ?? 0) + Number(deltas[c] ?? 0);
      patch[c] = ins.clamp === "min0" ? Math.max(0, next) : next;
    }
    const { error } = await applyWhere(supabase.from(def.table).update(patch), def, ins.where);
    if (error) throw new Error(error.message);
    return { affected: 1, row: patch };
  }

  if (ins.op === "delete") {
    if (!def.deletable) throw new Error("resource_not_deletable");
    const { error, count } = await applyWhere(
      supabase.from(def.table).delete({ count: "exact" }),
      def,
      ins.where,
    );
    if (error) throw new Error(error.message);
    return { affected: count ?? 0, row: null };
  }

  throw new Error("unknown_op");
}
