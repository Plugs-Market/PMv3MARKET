import { createClient } from "@supabase/supabase-js";

export async function handleTelegramStartRedirect(req: Request): Promise<Response> {
  try {
    const supabase = createClient<any>(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
    );
    const { data, error } = await supabase
      .from("telegram_config")
      .select("bot_username")
      .eq("id", 1)
      .maybeSingle();

    if (error || !data?.bot_username) {
      return new Response(
        "<!doctype html><meta charset=utf-8><title>Telegram</title><p>Bot Telegram non configuré.</p>",
        { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    const uname = String(data.bot_username).replace(/^@/, "");
    const url = `https://t.me/${encodeURIComponent(uname)}?start=login`;
    return new Response(null, { status: 302, headers: { Location: url } });
  } catch (_e) {
    return new Response("Internal error", { status: 500 });
  }
}
