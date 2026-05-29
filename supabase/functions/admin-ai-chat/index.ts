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
Tu aides l'administrateur à gérer sa boutique : analyse des ventes, rédaction de descriptions produits, annonces Telegram, FAQ, idées marketing, traduction, conseils business.
Tu as accès aux statistiques en temps réel de la boutique (ventes, produits, utilisateurs, etc.) qui te sont fournies dans le contexte ci-dessous.
Utilise ces données pour répondre précisément aux questions de l'admin. Si la donnée demandée n'est pas dans le contexte, dis-le honnêtement.
Réponds en français, de manière concise et structurée (markdown autorisé).`;

async function buildShopContext(supabase: any): Promise<string> {
  try {
    const now = new Date();
    const since24h = new Date(now.getTime() - 86_400_000).toISOString();
    const since7d = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const since30d = new Date(now.getTime() - 30 * 86_400_000).toISOString();

    const [
      ordersAll, orders24h, orders7d, orders30d,
      usersCount, productsCount, ticketsOpen, reviewsCount,
      topProducts, recentOrders,
    ] = await Promise.all([
      supabase.from("orders").select("total, status", { count: "exact" }),
      supabase.from("orders").select("total", { count: "exact" }).gte("created_at", since24h),
      supabase.from("orders").select("total", { count: "exact" }).gte("created_at", since7d),
      supabase.from("orders").select("total", { count: "exact" }).gte("created_at", since30d),
      supabase.from("app_users").select("id", { count: "exact", head: true }),
      supabase.from("products").select("id", { count: "exact", head: true }),
      supabase.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open"),
      supabase.from("product_reviews").select("id", { count: "exact", head: true }),
      supabase.from("order_items").select("product_id, quantity").limit(1000),
      supabase.from("orders").select("id, total, status, created_at, payment_method").order("created_at", { ascending: false }).limit(5),
    ]);

    const sum = (rows: any[] | null) => (rows ?? []).reduce((s, r) => s + Number(r.total || 0), 0);
    const byStatus: Record<string, number> = {};
    (ordersAll.data ?? []).forEach((o: any) => { byStatus[o.status] = (byStatus[o.status] || 0) + 1; });

    // Top produits
    const productSales: Record<string, number> = {};
    (topProducts.data ?? []).forEach((i: any) => {
      productSales[i.product_id] = (productSales[i.product_id] || 0) + Number(i.quantity || 0);
    });
    const topIds = Object.entries(productSales).sort((a, b) => b[1] - a[1]).slice(0, 5);
    let topNames: string[] = [];
    if (topIds.length > 0) {
      const { data: prods } = await supabase.from("products").select("id, name").in("id", topIds.map(([id]) => id));
      const nameById = new Map((prods ?? []).map((p: any) => [p.id, p.name]));
      topNames = topIds.map(([id, qty]) => `${nameById.get(id) ?? id}: ${qty}`);
    }

    return `### Statistiques boutique PLUGS MARKET (temps réel)
- Total commandes: ${ordersAll.count ?? 0} (CA total: ${sum(ordersAll.data).toFixed(2)} €)
- Commandes 24h: ${orders24h.count ?? 0} (${sum(orders24h.data).toFixed(2)} €)
- Commandes 7 jours: ${orders7d.count ?? 0} (${sum(orders7d.data).toFixed(2)} €)
- Commandes 30 jours: ${orders30d.count ?? 0} (${sum(orders30d.data).toFixed(2)} €)
- Statuts commandes: ${JSON.stringify(byStatus)}
- Utilisateurs inscrits: ${usersCount.count ?? 0}
- Produits au catalogue: ${productsCount.count ?? 0}
- Tickets support ouverts: ${ticketsOpen.count ?? 0}
- Avis produits: ${reviewsCount.count ?? 0}
- Top 5 produits (ventes par quantité): ${topNames.join(" | ") || "aucun"}
- 5 dernières commandes: ${JSON.stringify(recentOrders.data ?? [])}`;
  } catch (e) {
    console.error("buildShopContext error", e);
    return "### Statistiques boutique: indisponibles (erreur lors de la récupération)";
  }
}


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

      const shopContext = await buildShopContext(supabase);

      const messages = [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "system", content: shopContext },
        ...(hist ?? []).map((m) => ({ role: m.role, content: m.content })),
        { role: "user", content: message },
      ];


      const aiResp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${Deno.env.get("LOVABLE_API_KEY")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model: MODEL, messages }),
      });

      if (!aiResp.ok) {
        const t = await aiResp.text();
        console.error("AI gateway error:", aiResp.status, t);
        if (aiResp.status === 429) return json({ error: "IA surchargée, réessaie plus tard." }, 429);
        if (aiResp.status === 402) return json({ error: "Crédits IA épuisés. Recharge dans Settings > Workspace > Usage." }, 402);
        return json({ error: "Erreur IA" }, 500);
      }

      const ai = await aiResp.json();
      const assistantText: string = ai.choices?.[0]?.message?.content ?? "";

      if (assistantText.trim()) {
        await supabase.from("ai_messages").insert({
          conversation_id: convId, role: "assistant", content: assistantText,
        });
        await supabase.from("ai_conversations")
          .update({ updated_at: new Date().toISOString() }).eq("id", convId);
      }

      return json({
        success: true,
        conversation_id: convId,
        reply: assistantText,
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
