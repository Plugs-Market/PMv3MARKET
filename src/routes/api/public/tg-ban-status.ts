import { createFileRoute } from "@tanstack/react-router";

// 4.98.4 — Statut de bannissement d'un utilisateur de la Mini App (initData signé).
async function handle(initData: string) {
  const { getBotTokensByKind, verifyTelegramInitData } = await import("@/lib/server/telegram-verify.server");
  const kinds = (await getBotTokensByKind()) as Record<string, unknown>;
  const main = kinds["main"];
  const tokens = (Array.isArray(main) ? main : main ? [main] : []).map(String).filter(Boolean);
  const user = tokens.length ? await verifyTelegramInitData(initData, tokens) : null;
  if (!user) return Response.json({ error: "invalid_init_data" }, { status: 401 });
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const s = supabaseAdmin as any;
  const { data: row } = await s.from("telegram_interactions")
    .select("id, is_banned, ban_reason, ban_until").eq("chat_id", user.id).limit(1).maybeSingle();
  if (!row?.is_banned) return Response.json({ banned: false, reason: null, until: null });
  if (row.ban_until && new Date(row.ban_until).getTime() < Date.now()) {
    await s.from("telegram_interactions")
      .update({ is_banned: false, ban_reason: null, banned_at: null, ban_until: null }).eq("id", row.id);
    return Response.json({ banned: false, reason: null, until: null });
  }
  return Response.json({ banned: true, reason: row.ban_reason ?? null, until: row.ban_until ?? null });
}

export const Route = createFileRoute("/api/public/tg-ban-status")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(new URL(request.url).searchParams.get("initData") ?? ""),
      POST: async ({ request }) => {
        const body = (await request.json().catch(() => ({}))) as { initData?: unknown };
        return handle(typeof body?.initData === "string" ? body.initData.slice(0, 8192) : "");
      },
    },
  },
});
