import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { session_token } = await req.json();
    if (!session_token) throw new Error("Non authentifié");

    const tokenHash = await hashTokenSHA256(session_token);
    const { data: session } = await supabase
      .from("session_tokens")
      .select("user_id, expires_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (!session || new Date(session.expires_at) < new Date()) {
      throw new Error("Session invalide");
    }

    const { data: adminUser } = await supabase
      .from("app_users")
      .select("grade")
      .eq("id", session.user_id)
      .single();
    if (!adminUser || (adminUser.grade !== "Admin" && adminUser.grade !== "Demo Admin")) {
      throw new Error("Accès refusé");
    }

    // Parallel queries for all stats
    const [
      usersRes,
      ordersRes,
      orderItemsRes,
      productsRes,
      categoriesRes,
      subcategoriesRes,
      telegramRes,
      ticketsRes,
      reviewsRes,
      cartRes,
      faqRes,
    ] = await Promise.all([
      supabase.from("app_users").select("id, grade, balance_eur, created_at"),
      supabase.from("orders").select("id, total, status, created_at"),
      supabase.from("order_items").select("id, quantity, price"),
      supabase.from("products").select("id, product_type"),
      supabase.from("categories").select("id"),
      supabase.from("subcategories").select("id"),
      supabase.from("telegram_interactions").select("id, is_banned, message_count, first_seen_at"),
      supabase.from("support_tickets").select("id, status, created_at"),
      supabase.from("product_reviews").select("id, rating, created_at"),
      supabase.from("cart_items").select("id"),
      supabase.from("faq_items").select("id"),
    ]);

    const users = usersRes.data || [];
    const orders = ordersRes.data || [];
    const orderItems = orderItemsRes.data || [];
    const products = productsRes.data || [];
    const telegramUsers = telegramRes.data || [];
    const tickets = ticketsRes.data || [];
    const reviews = reviewsRes.data || [];

    // Users stats
    const totalUsers = users.length;
    const adminCount = users.filter((u: any) => u.grade === "Admin").length;
    const demoAdminCount = users.filter((u: any) => u.grade === "Demo Admin").length;
    const memberCount = users.filter((u: any) => u.grade === "membre").length;
    const totalBalance = users.reduce((s: number, u: any) => s + Number(u.balance_eur || 0), 0);
    const avgBalance = totalUsers > 0 ? totalBalance / totalUsers : 0;

    // Users registered in the last 7 / 30 days
    const now = new Date();
    const d7 = new Date(now.getTime() - 7 * 86400000);
    const d30 = new Date(now.getTime() - 30 * 86400000);
    const usersLast7d = users.filter((u: any) => new Date(u.created_at) >= d7).length;
    const usersLast30d = users.filter((u: any) => new Date(u.created_at) >= d30).length;

    // Orders stats
    const totalOrders = orders.length;
    const ordersByStatus: Record<string, number> = {};
    let totalRevenue = 0;
    const ordersLast7d = orders.filter((o: any) => new Date(o.created_at) >= d7).length;
    const ordersLast30d = orders.filter((o: any) => new Date(o.created_at) >= d30).length;
    for (const o of orders) {
      const s = (o as any).status;
      ordersByStatus[s] = (ordersByStatus[s] || 0) + 1;
      totalRevenue += Number((o as any).total || 0);
    }
    const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;
    const totalItemsSold = orderItems.reduce((s: number, i: any) => s + Number(i.quantity || 0), 0);

    // Products stats
    const totalProducts = products.length;
    const productsByType: Record<string, number> = {};
    for (const p of products) {
      const t = (p as any).product_type || "MEET-UP";
      productsByType[t] = (productsByType[t] || 0) + 1;
    }

    // Telegram stats
    const totalTelegramUsers = telegramUsers.length;
    const bannedTelegramUsers = telegramUsers.filter((t: any) => t.is_banned).length;
    const totalTelegramMessages = telegramUsers.reduce((s: number, t: any) => s + Number(t.message_count || 0), 0);
    const telegramLast7d = telegramUsers.filter((t: any) => new Date(t.first_seen_at) >= d7).length;

    // Tickets stats
    const totalTickets = tickets.length;
    const ticketsByStatus: Record<string, number> = {};
    for (const t of tickets) {
      const s = (t as any).status;
      ticketsByStatus[s] = (ticketsByStatus[s] || 0) + 1;
    }

    // Reviews stats
    const totalReviews = reviews.length;
    const avgRating = totalReviews > 0
      ? reviews.reduce((s: number, r: any) => s + Number(r.rating), 0) / totalReviews
      : 0;

    // Monthly registrations (last 6 months)
    const monthlyUsers: { month: string; count: number }[] = [];
    const monthlyOrders: { month: string; count: number; revenue: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const dEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const label = d.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
      monthlyUsers.push({
        month: label,
        count: users.filter((u: any) => {
          const cd = new Date(u.created_at);
          return cd >= d && cd < dEnd;
        }).length,
      });
      const monthOrders = orders.filter((o: any) => {
        const cd = new Date(o.created_at);
        return cd >= d && cd < dEnd;
      });
      monthlyOrders.push({
        month: label,
        count: monthOrders.length,
        revenue: monthOrders.reduce((s: number, o: any) => s + Number(o.total || 0), 0),
      });
    }

    const stats = {
      users: {
        total: totalUsers,
        admins: adminCount,
        demoAdmins: demoAdminCount,
        members: memberCount,
        totalBalance: Math.round(totalBalance * 100) / 100,
        avgBalance: Math.round(avgBalance * 100) / 100,
        last7d: usersLast7d,
        last30d: usersLast30d,
        monthly: monthlyUsers,
      },
      orders: {
        total: totalOrders,
        byStatus: ordersByStatus,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        avgValue: Math.round(avgOrderValue * 100) / 100,
        totalItemsSold,
        last7d: ordersLast7d,
        last30d: ordersLast30d,
        monthly: monthlyOrders,
      },
      products: {
        total: totalProducts,
        byType: productsByType,
        categories: (categoriesRes.data || []).length,
        subcategories: (subcategoriesRes.data || []).length,
      },
      telegram: {
        totalUsers: totalTelegramUsers,
        banned: bannedTelegramUsers,
        totalMessages: totalTelegramMessages,
        newLast7d: telegramLast7d,
      },
      tickets: {
        total: totalTickets,
        byStatus: ticketsByStatus,
      },
      reviews: {
        total: totalReviews,
        avgRating: Math.round(avgRating * 10) / 10,
      },
      misc: {
        activeCarts: (cartRes.data || []).length,
        faqItems: (faqRes.data || []).length,
      },
    };

    return new Response(JSON.stringify({ success: true, stats }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: (e as Error).message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});
