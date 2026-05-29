import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MODEL = "google/gemini-2.5-flash-lite"; // le plus économique
const RATE_PER_MIN = 10;
const RATE_PER_DAY = 200;
const MAX_HISTORY = 20;

const SYSTEM_PROMPT = `Tu es l'assistant IA d'administration de PLUGS MARKET, un site e-commerce.
Tu aides l'administrateur à : rédiger des descriptions produits, des annonces Telegram, des réponses FAQ,
analyser des idées marketing, traduire, et donner des conseils business.
Tu ne peux PAS modifier le site directement, ni accéder aux données en base.
Réponds en français, de manière concise et structurée (markdown autorisé).`;

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    const body = await req.json();
    const { session_token, action } = body;
    if (!session_token) {
      return json({ error: "Non authentifié" }, 401);
    }

    // Auth
    const tokenHash = await hashTokenSHA256(session_token);
    const { data: session } = await supabase
      .from("session_tokens")
      .select("user_id, expires_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (!session || new Date(session.expires_at) < new Date()) {
      return json({ error: "Session invalide" }, 401);
    }
    const { data: u } = await supabase
      .from("app_users").select("grade").eq("id", session.user_id).single();
    if (!u || u.grade !== "Admin") {
      return json({ error: "Accès réservé aux administrateurs" }, 403);
    }
    const userId = session.user_id as string;

    // ---- Actions ----
    if (action === "list_conversations") {
      const { data } = await supabase
        .from("ai_conversations")
        .select("id, title, updated_at")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(50);
      return json({ conversations: data ?? [] });
    }

    if (action === "get_messages") {
      const { conversation_id } = body;
      if (!conversation_id) return json({ error: "conversation_id requis" }, 400);
      const { data: conv } = await supabase
        .from("ai_conversations").select("user_id").eq("id", conversation_id).maybeSingle();
      if (!conv || conv.user_id !== userId) return json({ error: "Introuvable" }, 404);
      const { data } = await supabase
        .from("ai_messages")
        .select("id, role, content, created_at")
        .eq("conversation_id", conversation_id)
        .order("created_at", { ascending: true });
      return json({ messages: data ?? [] });
    }

    if (action === "delete_conversation") {
      const { conversation_id } = body;
      if (!conversation_id) return json({ error: "conversation_id requis" }, 400);
      await supabase.from("ai_conversations").delete()
        .eq("id", conversation_id).eq("user_id", userId);
      return json({ success: true });
    }

    if (action === "send") {
      const { conversation_id, message } = body;
      if (!message || typeof message !== "string" || message.trim().length === 0) {
        return json({ error: "Message vide" }, 400);
      }
      if (message.length > 8000) {
        return json({ error: "Message trop long (max 8000 caractères)" }, 400);
      }

      // Rate limit
      const now = new Date();
      const oneMinAgo = new Date(now.getTime() - 60_000).toISOString();
      const oneDayAgo = new Date(now.getTime() - 86_400_000).toISOString();
      const [{ count: cMin }, { count: cDay }] = await Promise.all([
        supabase.from("ai_rate_limit").select("id", { count: "exact", head: true })
          .eq("user_id", userId).gte("created_at", oneMinAgo),
        supabase.from("ai_rate_limit").select("id", { count: "exact", head: true })
          .eq("user_id", userId).gte("created_at", oneDayAgo),
      ]);
      if ((cMin ?? 0) >= RATE_PER_MIN) {
        return json({ error: `Limite atteinte (${RATE_PER_MIN} req/min). Patiente un instant.` }, 429);
      }
      if ((cDay ?? 0) >= RATE_PER_DAY) {
        return json({ error: `Quota journalier atteint (${RATE_PER_DAY} req/jour).` }, 429);
      }

      // Conversation
      let convId: string = conversation_id;
      if (!convId) {
        const title = message.slice(0, 60);
        const { data: created, error: cErr } = await supabase
          .from("ai_conversations").insert({ user_id: userId, title }).select("id").single();
        if (cErr || !created) return json({ error: "Création conversation échouée" }, 500);
        convId = created.id;
      } else {
        const { data: conv } = await supabase
          .from("ai_conversations").select("user_id").eq("id", convId).maybeSingle();
        if (!conv || conv.user_id !== userId) return json({ error: "Introuvable" }, 404);
      }

      // Historique
      const { data: hist } = await supabase
        .from("ai_messages")
        .select("role, content")
        .eq("conversation_id", convId)
        .order("created_at", { ascending: true })
        .limit(MAX_HISTORY);

      // Save user msg + log rate
      await Promise.all([
        supabase.from("ai_messages").insert({
          conversation_id: convId, role: "user", content: message,
        }),
        supabase.from("ai_rate_limit").insert({ user_id: userId }),
      ]);

      const messages = [
        { role: "system", content: SYSTEM_PROMPT },
        ...(hist ?? []).map((m) => ({ role: m.role, content: m.content })),
        { role: "user", content: message },
      ];

      const aiResp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${Deno.env.get("LOVABLE_API_KEY")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model: MODEL, messages, stream: true }),
      });

      if (!aiResp.ok) {
        const t = await aiResp.text();
        console.error("AI gateway error:", aiResp.status, t);
        if (aiResp.status === 429) return json({ error: "IA surchargée, réessaie plus tard." }, 429);
        if (aiResp.status === 402) return json({ error: "Crédits IA épuisés. Recharge dans Settings > Workspace > Usage." }, 402);
        return json({ error: "Erreur IA" }, 500);
      }

      // Stream + capture assistant content to save at end
      const reader = aiResp.body!.getReader();
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();
      let assistantText = "";
      let textBuffer = "";

      const stream = new ReadableStream({
        async start(controller) {
          // First, send the conversation id as a sentinel comment line
          controller.enqueue(encoder.encode(`: conversation_id=${convId}\n\n`));
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              const chunk = decoder.decode(value, { stream: true });
              textBuffer += chunk;

              // forward raw to client
              controller.enqueue(encoder.encode(chunk));

              // parse to accumulate assistant content
              let nl: number;
              while ((nl = textBuffer.indexOf("\n")) !== -1) {
                let line = textBuffer.slice(0, nl);
                textBuffer = textBuffer.slice(nl + 1);
                if (line.endsWith("\r")) line = line.slice(0, -1);
                if (!line.startsWith("data: ")) continue;
                const js = line.slice(6).trim();
                if (js === "[DONE]") continue;
                try {
                  const p = JSON.parse(js);
                  const c = p.choices?.[0]?.delta?.content;
                  if (typeof c === "string") assistantText += c;
                } catch { /* partial */ }
              }
            }
          } catch (e) {
            console.error("Stream error", e);
          } finally {
            controller.close();
            // Save assistant message
            if (assistantText.trim()) {
              await supabase.from("ai_messages").insert({
                conversation_id: convId, role: "assistant", content: assistantText,
              });
              await supabase.from("ai_conversations")
                .update({ updated_at: new Date().toISOString() }).eq("id", convId);
            }
          }
        },
      });

      return new Response(stream, {
        headers: {
          ...corsHeaders,
          "Content-Type": "text/event-stream",
          "X-Conversation-Id": convId,
        },
      });
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    console.error("admin-ai-chat error", e);
    return json({ error: e instanceof Error ? e.message : "Erreur" }, 500);
  }
});

function json(b: unknown, status = 200) {
  return new Response(JSON.stringify(b), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
