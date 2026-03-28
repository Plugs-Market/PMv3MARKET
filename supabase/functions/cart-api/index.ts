import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function validateUser(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  return user;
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

    const { action, token, product_id, variant_id, variant_label, price, quantity, item_id } = await req.json();

    const user = await validateUser(supabase, token);
    if (!user) {
      return new Response(JSON.stringify({ success: false, error: "Non authentifié" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 401,
      });
    }

    // GET CART
    if (action === "get_cart") {
      const { data: items, error } = await supabase
        .from("cart_items")
        .select("id, product_id, variant_id, variant_label, quantity, price, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: true });

      if (error) throw error;

      // Enrich with product names
      const productIds = [...new Set((items || []).map((i: any) => i.product_id))];
      let productsMap: Record<string, any> = {};
      if (productIds.length > 0) {
        const { data: products } = await supabase
          .from("products")
          .select("id, name, image_url")
          .in("id", productIds);
        for (const p of products || []) {
          productsMap[p.id] = p;
        }
      }

      const enriched = (items || []).map((item: any) => ({
        ...item,
        product_name: productsMap[item.product_id]?.name || "Produit inconnu",
        product_image: productsMap[item.product_id]?.image_url || null,
      }));

      return new Response(JSON.stringify({ success: true, items: enriched }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ADD TO CART
    if (action === "add_to_cart") {
      if (!product_id || !price) {
        return new Response(JSON.stringify({ success: false, error: "Données manquantes" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check if same product+variant already in cart
      let query = supabase
        .from("cart_items")
        .select("id, quantity")
        .eq("user_id", user.id)
        .eq("product_id", product_id);

      if (variant_id) {
        query = query.eq("variant_id", variant_id);
      } else {
        query = query.is("variant_id", null);
      }

      const { data: existing } = await query.maybeSingle();

      if (existing) {
        const { error } = await supabase
          .from("cart_items")
          .update({ quantity: existing.quantity + (quantity || 1) })
          .eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("cart_items").insert({
          user_id: user.id,
          product_id,
          variant_id: variant_id || null,
          variant_label: variant_label || null,
          quantity: quantity || 1,
          price,
        });
        if (error) throw error;
      }

      // Return updated count
      const { count } = await supabase
        .from("cart_items")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id);

      return new Response(JSON.stringify({ success: true, cart_count: count || 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // REMOVE FROM CART
    if (action === "remove_from_cart") {
      if (!item_id) {
        return new Response(JSON.stringify({ success: false, error: "ID manquant" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error } = await supabase
        .from("cart_items")
        .delete()
        .eq("id", item_id)
        .eq("user_id", user.id);
      if (error) throw error;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // UPDATE QUANTITY
    if (action === "update_quantity") {
      if (!item_id || !quantity || quantity < 1) {
        return new Response(JSON.stringify({ success: false, error: "Données invalides" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error } = await supabase
        .from("cart_items")
        .update({ quantity })
        .eq("id", item_id)
        .eq("user_id", user.id);
      if (error) throw error;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // CLEAR CART
    if (action === "clear_cart") {
      const { error } = await supabase
        .from("cart_items")
        .delete()
        .eq("user_id", user.id);
      if (error) throw error;

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // GET COUNT
    if (action === "get_count") {
      const { count } = await supabase
        .from("cart_items")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id);

      return new Response(JSON.stringify({ success: true, count: count || 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: false, error: "Action inconnue" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: (e as Error).message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
