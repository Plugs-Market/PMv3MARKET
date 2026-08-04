// API MCP administrateur : authentification par clé (key_token) au lieu d'une
// session admin. Permet à un assistant connecté au serveur MCP de lire et de
// modifier des produits de la boutique.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { encryptAES, decryptAES } from "../_shared/aes.ts";
import { validateMcpKey } from "../_shared/mcp-keys.ts";
import { hashSessionToken } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function sanitize(value: unknown, max = 4000): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/<\/?script[^>]*>/gi, "")
    .slice(0, max)
    .trim();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, ""),
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
    );

    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const action = String(body?.action || "");
    const rawKey = (req.headers.get("x-mcp-key") || body?.api_key) as unknown;

    const writeActions = new Set([
      "update_product",
      "set_variant_price",
      "create_product",
      "delete_product",
      "upload_image",
      "set_product_images",
      "set_variants",
    ]);
    const scope = action === "call" || action === "list_functions"
      ? "admin:full"
      : writeActions.has(action)
        ? "products:write"
        : "products:read";


    // --- Authentification : OAuth 2.1 (jeton vérifié) ou clé d'API MCP ---
    let key: { id?: string; name: string; scopes: string[]; created_by?: string | null } | null = null;

    const oauthToken = typeof body?.oauth_token === "string" ? body.oauth_token.trim() : "";
    if (oauthToken) {
      const { data: userData } = await supabase.auth.getUser(oauthToken);
      const email = userData?.user?.email?.trim().toLowerCase() || "";
      if (!email) return json({ error: "Jeton OAuth invalide" }, 401);
      const { data: allowed } = await supabase
        .from("mcp_oauth_admins")
        .select("id, email")
        .eq("email", email)
        .maybeSingle();
      if (!allowed) {
        return json({ error: "Compte OAuth non autorisé pour l'administration MCP" }, 403);
      }
      key = {
        name: `oauth:${email}`,
        scopes: ["products:read", "products:write", "admin:full"],
        created_by: null,
      };
    }

    if (!key) {
      key = await validateMcpKey(supabase, rawKey, scope);
    }
    if (!key) return json({ error: "Authentification MCP invalide ou permissions insuffisantes" }, 401);

    if (action === "whoami") {
      return json({ success: true, key_name: key.name, scopes: key.scopes });
    }

    if (action === "list_products") {
      const limit = Math.min(Math.max(Number(body?.limit) || 50, 1), 200);
      const q = sanitize(body?.query, 120).toLowerCase();
      const { data: rows, error } = await supabase
        .from("products")
        .select("id, name, price, is_active, is_pinned, product_type")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      const decrypted = await Promise.all(
        (rows || []).map(async (p: any) => ({ ...p, name: await decryptAES(p.name || "") })),
      );
      const products = decrypted
        .filter((p) => (q ? String(p.name).toLowerCase().includes(q) : true))
        .slice(0, limit);
      return json({ success: true, count: products.length, products });
    }

    if (action === "get_product") {
      const id = sanitize(body?.product_id, 60);
      const { data: p, error } = await supabase
        .from("products")
        .select("id, name, description, price, is_active, is_pinned, product_type, image_url")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      if (!p) return json({ error: "Produit introuvable" }, 404);
      const { data: variants } = await supabase
        .from("product_variants")
        .select("id, label, price, promo_price, sort_order")
        .eq("product_id", id)
        .order("sort_order", { ascending: true });
      return json({
        success: true,
        product: {
          ...p,
          name: await decryptAES(p.name || ""),
          description: p.description ? await decryptAES(p.description) : null,
          variants: variants || [],
        },
      });
    }

    if (action === "update_product") {
      const id = sanitize(body?.product_id, 60);
      if (!id) return json({ error: "product_id manquant" }, 400);
      const { data: existing } = await supabase
        .from("products")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      if (!existing) return json({ error: "Produit introuvable" }, 404);

      const updates: Record<string, unknown> = {};
      if (body?.name !== undefined) {
        const name = sanitize(body.name, 200);
        if (!name) return json({ error: "Nom invalide" }, 400);
        updates.name = await encryptAES(name);
      }
      if (body?.description !== undefined) {
        const desc = sanitize(body.description, 5000);
        updates.description = desc ? await encryptAES(desc) : null;
      }
      if (body?.price !== undefined) {
        const price = Number(body.price);
        if (!Number.isFinite(price) || price < 0) return json({ error: "Prix invalide" }, 400);
        updates.price = price;
      }
      if (body?.is_active !== undefined) updates.is_active = !!body.is_active;
      if (body?.is_pinned !== undefined) updates.is_pinned = !!body.is_pinned;
      if (Object.keys(updates).length === 0) return json({ error: "Aucun champ à modifier" }, 400);

      const { error } = await supabase.from("products").update(updates).eq("id", id);
      if (error) throw error;
      return json({ success: true, updated: Object.keys(updates) });
    }

    if (action === "set_variant_price") {
      const id = sanitize(body?.product_id, 60);
      const label = sanitize(body?.label, 120);
      const price = Number(body?.price);
      if (!id || !label) return json({ error: "product_id et label requis" }, 400);
      if (!Number.isFinite(price) || price < 0) return json({ error: "Prix invalide" }, 400);
      const { data: variant } = await supabase
        .from("product_variants")
        .select("id")
        .eq("product_id", id)
        .eq("label", label)
        .maybeSingle();
      if (!variant) return json({ error: "Déclinaison introuvable" }, 404);
      const patch: Record<string, unknown> = { price };
      if (body?.promo_price !== undefined) {
        const promo = body.promo_price === null ? null : Number(body.promo_price);
        if (promo !== null && (!Number.isFinite(promo) || promo < 0)) {
          return json({ error: "Prix promo invalide" }, 400);
        }
        patch.promo_price = promo;
      }
      const { error } = await supabase.from("product_variants").update(patch).eq("id", variant.id);
      if (error) throw error;
      return json({ success: true });
    }


    // --- Passerelle admin complète : appelle n'importe quelle fonction du panel ---
    const ALLOWED_FN = /^(admin-[a-z0-9-]+|themes-admin|support-tickets)$/;

    if (action === "list_functions") {
      return json({
        success: true,
        note: "Utilisez admin_call avec l'un de ces noms de fonction et l'action attendue par le panel admin.",
        functions: [
          "admin-shop", "admin-users", "admin-stats", "admin-website", "admin-blog",
          "admin-faq", "admin-media", "admin-pages", "admin-reseller", "admin-reseller-import",
          "admin-telegram", "admin-discord", "admin-wallet", "admin-eth-wallet", "admin-ltc-wallet",
          "admin-bitrefill", "admin-kinguin", "admin-stickers", "admin-database", "admin-backup",
          "admin-api-credentials", "admin-referral-tiers", "admin-widget-order", "admin-cbdeau",
          "admin-ai-chat", "themes-admin", "support-tickets",
        ],
      });
    }

    if (action === "call") {
      const fn = sanitize(body?.function, 60);
      if (!ALLOWED_FN.test(fn)) return json({ error: "Fonction non autorisée" }, 400);
      const payload = (body?.payload && typeof body.payload === "object" ? body.payload : {}) as Record<string, unknown>;
      if (!payload.action) return json({ error: "payload.action manquant" }, 400);

      // Résout un compte administrateur (le créateur de la clé, sinon le premier Admin)
      let adminId: string | null = null;
      if (key.created_by) {
        const { data } = await supabase
          .from("app_users").select("id, grade").eq("id", key.created_by).maybeSingle();
        if (data?.grade === "Admin") adminId = data.id as string;
      }
      if (!adminId) {
        const { data } = await supabase
          .from("app_users").select("id").eq("grade", "Admin")
          .order("created_at", { ascending: true }).limit(1).maybeSingle();
        adminId = (data?.id as string) || null;
      }
      if (!adminId) return json({ error: "Aucun compte administrateur disponible" }, 500);

      // Session admin éphémère (2 minutes), supprimée juste après l'appel
      const rawToken = crypto.randomUUID() + crypto.randomUUID();
      const tokenHash = await hashSessionToken(rawToken);
      const { data: sess, error: sessErr } = await supabase
        .from("session_tokens")
        .insert({
          user_id: adminId,
          token_hash: tokenHash,
          expires_at: new Date(Date.now() + 120_000).toISOString(),
        })
        .select("id")
        .single();
      if (sessErr) throw sessErr;

      try {
        const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
        const res = await fetch(
          `${(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "")}/functions/v1/${fn}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
            },
            body: JSON.stringify({ ...payload, session_token: rawToken }),
          },
        );
        const text = await res.text();
        let parsed: unknown = null;
        try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { raw: text.slice(0, 4000) }; }
        return json({ success: res.ok, status: res.status, function: fn, result: parsed }, res.ok ? 200 : 200);
      } finally {
        await supabase.from("session_tokens").delete().eq("id", sess.id);
      }
    }

    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erreur inconnue" }, 500);
  }
});
