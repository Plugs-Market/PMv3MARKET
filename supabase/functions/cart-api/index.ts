import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { SITE_BASE_URL } from "../_shared/site-url.ts";
import { notifyAdmin } from "../_shared/notify-admin.ts";
import { autoForwardPaidOrder } from "../_shared/reseller-forward.ts";
import {
  isValidPaypalFFTransactionId,
  normalizePaypalFFTransactionId,
  isPaypalFFDuplicateError,
  PAYPAL_FF_DUPLICATE_MESSAGE,
  PAYPAL_FF_INVALID_FORMAT_MESSAGE,
  PAYPAL_FF_AMOUNT_MISMATCH_MESSAGE,
} from "../_shared/paypal-ff.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// --- AES-256-GCM Decryption helpers ---
function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

let _cachedKey: CryptoKey | null = null;
async function getAESKey(): Promise<CryptoKey> {
  if (_cachedKey) return _cachedKey;
  const keyHex = Deno.env.get("AES_ENCRYPTION_KEY");
  if (!keyHex) throw new Error("AES_ENCRYPTION_KEY not set");
  let keyBytes: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    keyBytes = hexToBytes(keyHex);
  } else {
    const encoded = new TextEncoder().encode(keyHex);
    const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
    keyBytes = new Uint8Array(hashBuffer);
  }
  _cachedKey = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  return _cachedKey;
}

async function decryptAES(encrypted: string): Promise<string> {
  const key = await getAESKey();
  const [ivB64, ctB64] = encrypted.split(":");
  if (!ivB64 || !ctB64) return encrypted;
  try {
    const iv = base64ToBytes(ivB64);
    const ciphertext = base64ToBytes(ctB64);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return new TextDecoder().decode(decrypted);
  } catch {
    return encrypted;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

async function encryptAES(plaintext: string): Promise<string> {
  const key = await getAESKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return bytesToBase64(iv) + ":" + bytesToBase64(new Uint8Array(ciphertext));
}

async function hashTokenSHA256(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function validateUser(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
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

    const body = await req.json();
    const { action, token, product_id, variant_id, variant_label, price, quantity, item_id, shipping_method_id, shipping_info, coupon_code, selected_product_type, payment_method, gift_redemption_id } = body;

    const user = await validateUser(supabase, token);
    if (!user) {
      // 200 volontaire : pas de session valide (invité, token expiré, logout)
      // évite de remonter des "runtime error" 401 dans l'overlay côté client.
      return new Response(JSON.stringify({ success: false, error: "Non authentifié", requires_auth: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    }

    // GET CART
    if (action === "get_cart") {
      const { data: items, error } = await supabase
        .from("cart_items")
        .select("id, product_id, variant_id, variant_label, quantity, price, selected_product_type, created_at, gift_redemption_id")
        .eq("user_id", user.id)
        .order("created_at", { ascending: true });

      if (error) throw error;

      // Enrich with product names + categories
      const productIds = [...new Set((items || []).map((i: any) => i.product_id))];
      let productsMap: Record<string, any> = {};
      let productCatsMap: Record<string, string[]> = {};
      if (productIds.length > 0) {
        const [{ data: products }, { data: pcs }] = await Promise.all([
          supabase.from("products").select("id, name, image_url, product_type").in("id", productIds),
          supabase.from("product_categories").select("product_id, category_id").in("product_id", productIds),
        ]);
        for (const p of products || []) productsMap[p.id] = p;
        for (const pc of pcs || []) {
          if (!productCatsMap[pc.product_id]) productCatsMap[pc.product_id] = [];
          productCatsMap[pc.product_id].push(pc.category_id);
        }
      }

      const enriched = await Promise.all(
        (items || []).map(async (item: any) => {
          const product = productsMap[item.product_id];
          let productName = product?.name || "Produit inconnu";
          try {
            productName = await decryptAES(productName);
          } catch {}
          let variantLabel = item.variant_label;
          if (variantLabel) {
            try {
              variantLabel = await decryptAES(variantLabel);
            } catch {}
          }
          return {
            ...item,
            variant_label: variantLabel,
            product_name: productName,
            product_image: product?.image_url || null,
            product_type: product?.product_type || "MEET-UP",
            selected_product_type: item.selected_product_type || null,
            category_ids: productCatsMap[item.product_id] || [],
          };
        })
      );

      return new Response(JSON.stringify({ success: true, items: enriched }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ADD TO CART
    if (action === "add_to_cart") {
      if (!product_id || price === undefined || price === null) {
        return new Response(JSON.stringify({ success: false, error: "Données manquantes" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Gift claim: validate the redemption belongs to this user and is still pending.
      // Skip if a cart_item with this redemption already exists (idempotent).
      let effectiveGiftRedemptionId: string | null = null;
      let effectivePrice = price;
      if (gift_redemption_id) {
        const { data: redemption } = await supabase
          .from("gift_redemptions")
          .select("id, user_id, product_id, variant_id, status, claimed_at")
          .eq("id", gift_redemption_id)
          .maybeSingle();
        if (!redemption || redemption.user_id !== user.id) {
          return new Response(JSON.stringify({ success: false, error: "Cadeau introuvable" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (redemption.status !== "pending" || redemption.claimed_at) {
          return new Response(JSON.stringify({ success: false, error: "Ce cadeau a déjà été récupéré" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (redemption.product_id !== product_id || (redemption.variant_id || null) !== (variant_id || null)) {
          return new Response(JSON.stringify({ success: false, error: "Le produit ne correspond pas au cadeau" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const { data: existingGiftItem } = await supabase
          .from("cart_items")
          .select("id")
          .eq("gift_redemption_id", gift_redemption_id)
          .maybeSingle();
        if (existingGiftItem) {
          const { count: c0 } = await supabase
            .from("cart_items")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id);
          return new Response(JSON.stringify({ success: true, cart_count: c0 || 0, already: true }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        effectiveGiftRedemptionId = gift_redemption_id;
        effectivePrice = 0;
      }


      // Block VITRINE products from being added to cart
      const { data: productCheck } = await supabase
        .from("products")
        .select("product_type, stock_tracking_enabled")
        .eq("id", product_id)
        .maybeSingle();
      const productTypes = (productCheck?.product_type || "").split(",").map((s: string) => s.trim()).filter(Boolean);
      const allVitrine = productTypes.length > 0 && productTypes.every((t: string) => t === "VITRINE");
      if (allVitrine || selected_product_type === "VITRINE") {
        return new Response(JSON.stringify({ success: false, error: "Ce produit est en vitrine et n'est pas disponible à l'achat." }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Mutual exclusion: cart cannot mix MEET-UP/LIVRAISON with ENVOIE POSTAL
      {
        const isMeetupLike = (t: string) => t === "MEET-UP" || t === "LIVRAISON";
        const incomingType = (selected_product_type
          || productTypes.find((t: string) => isMeetupLike(t) || t === "ENVOIE POSTAL")
          || productTypes[0]
          || "");
        const incomingIsMeetup = isMeetupLike(incomingType);
        const incomingIsPostal = incomingType === "ENVOIE POSTAL";
        if (incomingIsMeetup || incomingIsPostal) {
          const { data: currentCart } = await supabase
            .from("cart_items")
            .select("product_id, selected_product_type")
            .eq("user_id", user.id);
          if (currentCart && currentCart.length > 0) {
            const otherIds = [...new Set(currentCart.map((c: any) => c.product_id))];
            const { data: otherProducts } = await supabase
              .from("products").select("id, product_type").in("id", otherIds);
            const ptMap: Record<string, string> = {};
            for (const p of otherProducts || []) ptMap[p.id] = p.product_type || "";
            const hasOpposite = currentCart.some((c: any) => {
              const eff = c.selected_product_type
                || (ptMap[c.product_id] || "").split(",").map((s: string) => s.trim()).filter(Boolean)[0]
                || "";
              return incomingIsMeetup ? eff === "ENVOIE POSTAL" : isMeetupLike(eff);
            });
            if (hasOpposite) {
              return new Response(JSON.stringify({
                success: false,
                error: incomingIsMeetup
                  ? "Votre panier contient déjà des produits en envoi postal. Videz-le pour ajouter ce produit."
                  : "Votre panier contient déjà des produits MEET-UP / LIVRAISON. Videz-le pour ajouter un produit en envoi postal.",
              }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
            }
          }
        }
      }

      // Menus exclusifs : certains menus interdisent le mélange avec d'autres menus
      {
        const { data: cartRows } = await supabase
          .from("cart_items")
          .select("product_id")
          .eq("user_id", user.id);
        const cartProductIds = [...new Set((cartRows || []).map((c: any) => c.product_id))].filter(
          (pid: string) => pid !== product_id,
        );
        if (cartProductIds.length > 0) {
          const allIds = [...cartProductIds, product_id];
          const [{ data: pcRows }, { data: prodRows }] = await Promise.all([
            supabase.from("product_categories").select("product_id, category_id").in("product_id", allIds),
            supabase.from("products").select("id, category_id").in("id", allIds),
          ]);
          const catsOf = new Map<string, Set<string>>();
          for (const id of allIds) catsOf.set(id, new Set());
          for (const r of prodRows || []) if (r.category_id) catsOf.get(r.id)?.add(r.category_id);
          for (const r of pcRows || []) catsOf.get(r.product_id)?.add(r.category_id);

          const incomingCats = catsOf.get(product_id) || new Set<string>();
          const cartCats = new Set<string>();
          for (const id of cartProductIds) for (const c of catsOf.get(id) || []) cartCats.add(c);

          const involved = [...new Set([...incomingCats, ...cartCats])];
          if (involved.length > 0) {
            const { data: catRows } = await supabase
              .from("categories")
              .select("id, exclusive_cart")
              .in("id", involved);
            const exclusive = new Set(
              (catRows || []).filter((c: any) => c.exclusive_cart).map((c: any) => c.id),
            );
            if (exclusive.size > 0) {
              const incomingExclusive = [...incomingCats].some((c) => exclusive.has(c));
              const cartExclusive = [...cartCats].some((c) => exclusive.has(c));
              // Un produit d'un menu exclusif ne peut cohabiter qu'avec des produits du même menu
              const sameMenu = [...incomingCats].some((c) => cartCats.has(c));
              if ((incomingExclusive || cartExclusive) && !sameMenu) {
                return new Response(JSON.stringify({
                  success: false,
                  error: "Ce menu n'autorise pas d'être commandé avec des produits d'un autre menu. Videz votre panier pour continuer.",
                }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
              }
            }
          }
        }
      }



      // Stock availability check (when tracking enabled)
      if (productCheck?.stock_tracking_enabled) {
        let groupIdForStock: string | null = null;
        let perUnitDeduction = 1;
        if (variant_id) {
          const { data: v } = await supabase
            .from("product_variants")
            .select("group_id, stock_deduction")
            .eq("id", variant_id)
            .maybeSingle();
          groupIdForStock = v?.group_id || null;
          perUnitDeduction = v?.stock_deduction != null ? Number(v.stock_deduction) : 1;
          if (!isFinite(perUnitDeduction) || perUnitDeduction < 0) perUnitDeduction = 1;
        }

        // Existing cart qty for same variant
        let existQ = supabase
          .from("cart_items")
          .select("quantity, variant_id")
          .eq("user_id", user.id)
          .eq("product_id", product_id);
        const { data: existingCart } = await existQ;
        const sameVariantQty = (existingCart || [])
          .filter((c: any) => (c.variant_id || null) === (variant_id || null))
          .reduce((a: number, c: any) => a + Number(c.quantity || 0), 0);

        // Available stock for this group
        let stockQ = supabase
          .from("product_stocks")
          .select("quantity")
          .eq("product_id", product_id);
        stockQ = groupIdForStock
          ? stockQ.eq("variant_group_id", groupIdForStock)
          : stockQ.is("variant_group_id", null);
        const { data: stockRows } = await stockQ;
        const available = (stockRows || []).reduce((a: number, r: any) => a + Number(r.quantity || 0), 0);

        const requested = (sameVariantQty + (quantity || 1)) * perUnitDeduction;
        if (requested > available) {
          return new Response(JSON.stringify({ success: false, error: "Stock insuffisant pour ce produit" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // Gift cart lines are always inserted as a separate row (price=0, linked to redemption).
      if (effectiveGiftRedemptionId) {
        const { error } = await supabase.from("cart_items").insert({
          user_id: user.id,
          product_id,
          variant_id: variant_id || null,
          variant_label: variant_label || null,
          quantity: 1,
          price: 0,
          selected_product_type: selected_product_type || null,
          gift_redemption_id: effectiveGiftRedemptionId,
        });
        if (error) throw error;
      } else {
        // Check if same product+variant+selected_type already in cart (paid lines only)
        let query = supabase
          .from("cart_items")
          .select("id, quantity")
          .eq("user_id", user.id)
          .eq("product_id", product_id)
          .is("gift_redemption_id", null);

        if (variant_id) {
          query = query.eq("variant_id", variant_id);
        } else {
          query = query.is("variant_id", null);
        }

        if (selected_product_type) {
          query = query.eq("selected_product_type", selected_product_type);
        } else {
          query = query.is("selected_product_type", null);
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
            price: effectivePrice,
            selected_product_type: selected_product_type || null,
          });
          if (error) throw error;
        }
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

    // VALIDATE COUPON
    if (action === "validate_coupon") {
      if (!coupon_code?.trim()) {
        return new Response(JSON.stringify({ success: false, error: "Code manquant" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: coupon } = await supabase
        .from("coupons")
        .select("*")
        .eq("code", coupon_code.trim().toUpperCase())
        .eq("is_active", true)
        .maybeSingle();
      if (!coupon) {
        return new Response(JSON.stringify({ success: false, error: "Code promo invalide" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Check single use
      if (coupon.usage_limit === "single") {
        const { data: used } = await supabase
          .from("coupon_uses")
          .select("id")
          .eq("coupon_id", coupon.id)
          .eq("user_id", user.id)
          .maybeSingle();
        if (used) {
          return new Response(JSON.stringify({ success: false, error: "Vous avez déjà utilisé ce coupon" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
      return new Response(JSON.stringify({
        success: true,
        coupon: {
          id: coupon.id,
          code: coupon.code,
          discount_type: coupon.discount_type,
          discount_value: Number(coupon.discount_value),
          scope: coupon.scope,
          product_ids: coupon.product_ids || [],
        },
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // CHECKOUT - Validate cart and pay with chosen method (balance | btc | ltc | eth | pcs)
    if (action === "checkout") {
      const chosenMethod = (payment_method || "balance") as string;
      const validMethods = ["balance", "btc", "ltc", "eth", "pcs", "paypal_ff"];
      if (!validMethods.includes(chosenMethod)) {
        return new Response(JSON.stringify({ success: false, error: "Méthode de paiement invalide" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (chosenMethod !== "balance") {
        const { data: pm } = await supabase
          .from("payment_methods")
          .select("is_enabled")
          .eq("code", chosenMethod)
          .maybeSingle();
        if (!pm?.is_enabled) {
          return new Response(JSON.stringify({ success: false, error: "Mode de paiement désactivé" }), {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // For paypal_ff, also ensure settings are fully configured before accepting checkout.
      let paypalFFEmail: string | null = null;
      if (chosenMethod === "paypal_ff") {
        const { data: pps } = await supabase
          .from("paypal_ff_settings")
          .select("paypal_email, is_active")
          .eq("id", 1)
          .maybeSingle();
        if (!pps?.is_active || !pps?.paypal_email) {
          return new Response(JSON.stringify({ success: false, error: "PayPal F&F n'est pas configuré" }), {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        paypalFFEmail = pps.paypal_email;
      }

      const { data: cartItems, error: cartErr } = await supabase
        .from("cart_items")
        .select("id, product_id, variant_id, variant_label, quantity, price, selected_product_type, gift_redemption_id")
        .eq("user_id", user.id);

      if (cartErr) throw cartErr;
      if (!cartItems || cartItems.length === 0) {
        return new Response(JSON.stringify({ success: false, error: "Panier vide" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const productIds = [...new Set(cartItems.map((i: any) => i.product_id))];
      let productsMap: Record<string, any> = {};
      if (productIds.length > 0) {
        const { data: products } = await supabase
          .from("products")
          .select("id, name, product_type, stock_tracking_enabled, reseller_source_id, reseller_meta")
          .in("id", productIds);
        const srcIds = [...new Set((products || []).map((p: any) => p.reseller_source_id).filter(Boolean))];
        const srcMap: Record<string, any> = {};
        if (srcIds.length > 0) {
          const { data: srcs } = await supabase
            .from("reseller_sources")
            .select("id, label, default_markup_percent")
            .in("id", srcIds);
          for (const s of srcs || []) srcMap[s.id] = s;
        }
        for (const p of products || []) {
          const meta = (p.reseller_meta || {}) as any;
          const src = p.reseller_source_id ? srcMap[p.reseller_source_id] : null;
          const base = {
            product_type: p.product_type,
            stock_tracking_enabled: !!p.stock_tracking_enabled,
            reseller_source_id: p.reseller_source_id || null,
            reseller_source_label: src?.label || meta.supplier_label || null,
            reseller_unit_cost_eur: meta.reseller_price != null ? Number(meta.reseller_price) : null,
            reseller_variant_costs:
              meta.variant_costs && typeof meta.variant_costs === "object" ? meta.variant_costs : null,
            reseller_markup_percent:
              meta.markup_percent != null
                ? Number(meta.markup_percent)
                : src?.default_markup_percent != null
                  ? Number(src.default_markup_percent)
                  : null,
            reseller_supplier_name: meta.supplier_name || null,
          };
          try { productsMap[p.id] = { ...base, name: await decryptAES(p.name) }; }
          catch { productsMap[p.id] = { ...base, name: p.name }; }
        }
      }

      // SECURITY: Recompute every item price from the authoritative product/variant
      // tables. The `price` column on cart_items is a client-supplied display hint
      // and MUST NOT be trusted for billing — otherwise a tampered add_to_cart
      // request could let a user check out for 0 €.
      {
        const variantIdsAll = [...new Set(cartItems.filter((i: any) => i.variant_id).map((i: any) => i.variant_id))];
        const variantPriceMap: Record<string, number> = {};
        const variantCostMap: Record<string, number> = {};
        if (variantIdsAll.length > 0) {
          const { data: vs } = await supabase
            .from("product_variants")
            .select("id, product_id, group_id, label, price, promo_price")
            .in("id", variantIdsAll);
          const groupIds = [...new Set((vs || []).map((v: any) => v.group_id).filter(Boolean))];
          const groupNames: Record<string, string> = {};
          if (groupIds.length > 0) {
            const { data: groups } = await supabase.from("product_variant_groups").select("id, name").in("id", groupIds);
            for (const group of groups || []) groupNames[group.id] = String(group.name || "").trim().toLowerCase();
          }
          for (const v of vs || []) {
            const base = Number(v.price);
            const promo = v.promo_price != null ? Number(v.promo_price) : null;
            const p = promo != null && Number.isFinite(promo) && promo >= 0 && promo < base ? promo : base;
            variantPriceMap[v.id] = Number.isFinite(p) && p >= 0 ? p : 0;
            const costs = productsMap[v.product_id]?.reseller_variant_costs as Record<string, unknown> | null;
            const cost = Number(costs?.[`${v.group_id ? groupNames[v.group_id] || "" : ""}|${String(v.label || "").trim().toLowerCase()}`]);
            if (Number.isFinite(cost) && cost > 0) variantCostMap[v.id] = cost;
          }
        }
        const productPriceMap: Record<string, number> = {};
        if (productIds.length > 0) {
          const { data: ps } = await supabase
            .from("products")
            .select("id, price")
            .in("id", productIds);
          for (const p of ps || []) {
            const v = Number(p.price);
            productPriceMap[p.id] = Number.isFinite(v) && v >= 0 ? v : 0;
          }
        }
        for (const it of cartItems) {
          // Gift lines are always free regardless of underlying price.
          if (it.gift_redemption_id) { it.price = 0; continue; }
          const canonical = it.variant_id
            ? variantPriceMap[it.variant_id]
            : productPriceMap[it.product_id];
          if (canonical === undefined) {
            return new Response(JSON.stringify({ success: false, error: "Produit ou variante introuvable" }), {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
          it.price = canonical;
          if (it.variant_id && variantCostMap[it.variant_id] != null) it.reseller_unit_cost_eur = variantCostMap[it.variant_id];
        }
      }

      // Stock availability check for tracked products
      {
        const trackedIds = productIds.filter((id: string) => productsMap[id]?.stock_tracking_enabled);
        if (trackedIds.length > 0) {
          const variantIds = [...new Set(cartItems.filter((i: any) => i.variant_id).map((i: any) => i.variant_id))];
          const variantInfo: Record<string, { group_id: string | null; stock_deduction: number }> = {};
          if (variantIds.length > 0) {
            const { data: vs } = await supabase
              .from("product_variants")
              .select("id, group_id, stock_deduction")
              .in("id", variantIds);
            for (const v of vs || []) {
              const d = v.stock_deduction != null ? Number(v.stock_deduction) : 1;
              variantInfo[v.id] = { group_id: v.group_id || null, stock_deduction: isFinite(d) && d >= 0 ? d : 1 };
            }
          }
          const { data: allStocks } = await supabase
            .from("product_stocks")
            .select("product_id, variant_group_id, quantity")
            .in("product_id", trackedIds);
          const stockKey = (pid: string, gid: string | null) => `${pid}|${gid || "_none_"}`;
          const stockAvail: Record<string, number> = {};
          for (const s of allStocks || []) {
            const k = stockKey(s.product_id, s.variant_group_id || null);
            stockAvail[k] = (stockAvail[k] || 0) + Number(s.quantity || 0);
          }
          // Aggregate requested per (product, group)
          const requested: Record<string, number> = {};
          for (const it of cartItems) {
            if (!productsMap[it.product_id]?.stock_tracking_enabled) continue;
            const info = it.variant_id ? variantInfo[it.variant_id] : null;
            const gid = info?.group_id || null;
            const ded = info?.stock_deduction ?? 1;
            const k = stockKey(it.product_id, gid);
            requested[k] = (requested[k] || 0) + Number(it.quantity || 0) * ded;
          }
          for (const k of Object.keys(requested)) {
            if (requested[k] > (stockAvail[k] || 0)) {
              const pname = productsMap[k.split("|")[0]]?.name || "un produit";
              return new Response(JSON.stringify({ success: false, error: `Stock insuffisant pour ${pname}` }), {
                headers: { ...corsHeaders, "Content-Type": "application/json" },
              });
            }
          }
        }
      }

      const itemEffectiveType = (i: any): string => {
        if (i.selected_product_type) return i.selected_product_type;
        const pt = productsMap[i.product_id]?.product_type || "";
        const types = pt.split(",").map((t: string) => t.trim()).filter(Boolean);
        return types[0] || "";
      };

      const hasPostal = cartItems.some((i: any) => itemEffectiveType(i) === "ENVOIE POSTAL");

      let shippingCost = 0;
      const chosenShipping: { id: string; title: string; price: number }[] = [];
      if (hasPostal) {
        // Accept a single method (legacy) or several (one per menu group)
        const rawSelections: any[] = Array.isArray(body.shipping_selections) && body.shipping_selections.length > 0
          ? body.shipping_selections
          : Array.isArray(body.shipping_method_ids) && body.shipping_method_ids.length > 0
            ? body.shipping_method_ids.map((id: string) => ({ shipping_method_id: id }))
            : shipping_method_id
              ? [{ shipping_method_id, shipping_info }]
              : [];
        const selectedIds = [...new Set(rawSelections.map((s: any) => s?.shipping_method_id).filter(Boolean))];
        if (selectedIds.length === 0) {
          return new Response(JSON.stringify({ success: false, error: "Méthode d'envoi requise" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const { data: sms } = await supabase
          .from("shipping_methods")
          .select("id, title, price, is_active, form_fields")
          .in("id", selectedIds)
          .eq("is_active", true);
        if (!sms || sms.length !== selectedIds.length) {
          return new Response(JSON.stringify({ success: false, error: "Méthode d'envoi invalide" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        for (const sm of sms) {
          shippingCost += Number(sm.price);
          chosenShipping.push({ id: sm.id, title: sm.title, price: Number(sm.price) });
        }


        // Every postal menu must be covered by at least one selected method,
        // and every selected method must be offered by at least one menu.
        const postalProductIds = cartItems
          .filter((i: any) => itemEffectiveType(i) === "ENVOIE POSTAL")
          .map((i: any) => i.product_id);
        if (postalProductIds.length > 0) {
          const { data: pcs } = await supabase
            .from("product_categories")
            .select("product_id, category_id")
            .in("product_id", postalProductIds);
          const catIds = [...new Set((pcs || []).map((r: any) => r.category_id))];
          if (catIds.length > 0) {
            const { data: csmAll } = await supabase
              .from("category_shipping_methods")
              .select("category_id, shipping_method_id")
              .in("category_id", catIds);
            const byCat: Record<string, Set<string>> = {};
            for (const r of csmAll || []) {
              if (!byCat[r.category_id]) byCat[r.category_id] = new Set();
              byCat[r.category_id].add(r.shipping_method_id);
            }
            const catsByProduct: Record<string, string[]> = {};
            for (const r of pcs || []) {
              if (!catsByProduct[r.product_id]) catsByProduct[r.product_id] = [];
              catsByProduct[r.product_id].push(r.category_id);
            }
            // Coverage check per postal product
            for (const pid of postalProductIds) {
              const cats = catsByProduct[pid] || [];
              let unrestricted = cats.length === 0;
              const allowed = new Set<string>();
              for (const cid of cats) {
                const set = byCat[cid];
                if (!set || set.size === 0) { unrestricted = true; continue; }
                set.forEach((id: string) => allowed.add(id));
              }
              if (unrestricted) continue;
              if (!selectedIds.some((id) => allowed.has(id))) {
                return new Response(JSON.stringify({ success: false, error: "Un mode d'envoi est manquant pour un des menus de votre panier" }), {
                  headers: { ...corsHeaders, "Content-Type": "application/json" },
                });
              }
            }
            // Each selected method must be usable by at least one postal menu
            const anyUnrestricted = postalProductIds.some((pid) => {
              const cats = catsByProduct[pid] || [];
              if (cats.length === 0) return true;
              return cats.some((cid) => !byCat[cid] || byCat[cid].size === 0);
            });
            if (!anyUnrestricted) {
              const offered = new Set<string>();
              for (const cid of catIds) (byCat[cid] || new Set()).forEach((id: string) => offered.add(id));
              for (const id of selectedIds) {
                if (!offered.has(id)) {
                  return new Response(JSON.stringify({ success: false, error: "Cette méthode d'envoi n'est pas disponible pour un des produits du panier" }), {
                    headers: { ...corsHeaders, "Content-Type": "application/json" },
                  });
                }
              }
            }
          }
        }

        // Required form fields per selected method
        for (const sm of sms) {
          const formFields = Array.isArray(sm.form_fields) ? sm.form_fields : [];
          const requiredFields = formFields.filter((f: any) => f.required);
          if (requiredFields.length === 0) continue;
          const sel = rawSelections.find((s: any) => s?.shipping_method_id === sm.id);
          const info = (sel?.shipping_info && typeof sel.shipping_info === "object")
            ? sel.shipping_info
            : (shipping_info && typeof shipping_info === "object" ? shipping_info : null);
          if (!info) {
            return new Response(JSON.stringify({ success: false, error: "Informations de livraison requises" }), {
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
          for (const field of requiredFields) {
            const direct = info[field.label];
            const prefixed = info[`${sm.title} — ${field.label}`];
            if (!String(direct ?? prefixed ?? "").trim()) {
              return new Response(JSON.stringify({ success: false, error: `Champ requis: ${field.label}` }), {
                headers: { ...corsHeaders, "Content-Type": "application/json" },
              });
            }
          }
        }
      }

      const itemsTotal = cartItems.reduce((s: number, i: any) => s + i.price * i.quantity, 0);

      let discount = 0;
      let appliedCoupon: any = null;
      if (coupon_code?.trim()) {
        const { data: coupon } = await supabase
          .from("coupons")
          .select("*")
          .eq("code", coupon_code.trim().toUpperCase())
          .eq("is_active", true)
          .maybeSingle();
        if (coupon) {
          let canUse = true;
          if (coupon.usage_limit === "single") {
            const { data: used } = await supabase
              .from("coupon_uses")
              .select("id")
              .eq("coupon_id", coupon.id)
              .eq("user_id", user.id)
              .maybeSingle();
            if (used) canUse = false;
          }
          if (canUse) {
            appliedCoupon = coupon;
            let discountBase = itemsTotal;
            if (coupon.scope === "products" && Array.isArray(coupon.product_ids) && coupon.product_ids.length > 0) {
              discountBase = cartItems
                .filter((i: any) => coupon.product_ids.includes(i.product_id))
                .reduce((s: number, i: any) => s + i.price * i.quantity, 0);
            }
            if (coupon.discount_type === "percent") {
              discount = discountBase * (Number(coupon.discount_value) / 100);
            } else {
              discount = Math.min(Number(coupon.discount_value), discountBase);
            }
            discount = Math.round(discount * 100) / 100;
          }
        }
      }

      const total = Math.max(0, itemsTotal + shippingCost - discount);

      // Minimum-order enforcement (shop-wide). Blocks checkout when the items
      // subtotal is below the configured amount.
      {
        const { data: siteMin } = await supabase
          .from("site_settings")
          .select("min_order_enabled, min_order_amount")
          .eq("id", 1)
          .maybeSingle();
        if (siteMin?.min_order_enabled) {
          const minAmount = Number(siteMin.min_order_amount) || 0;
          if (minAmount > 0 && itemsTotal < minAmount) {
            const missing = Math.max(0, minAmount - itemsTotal);
            return new Response(
              JSON.stringify({
                success: false,
                error: `Montant minimum de commande : ${minAmount.toFixed(2)} €. Il manque ${missing.toFixed(2)} € pour valider votre panier.`,
              }),
              { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }
      }

      let newBalance: number | null = null;
      if (chosenMethod === "balance") {
        const { data: userData } = await supabase
          .from("app_users")
          .select("balance_eur")
          .eq("id", user.id)
          .single();

        if (!userData || Number(userData.balance_eur) < total) {
          return new Response(JSON.stringify({ success: false, error: "Solde insuffisant" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        newBalance = Number(userData.balance_eur) - total;
        const { error: balErr } = await supabase
          .from("app_users")
          .update({ balance_eur: newBalance })
          .eq("id", user.id);
        if (balErr) throw balErr;
      }

      const orderStatus = chosenMethod === "balance" ? "payee" : "en_attente";

      const { data: order, error: orderErr } = await supabase
        .from("orders")
        .insert({
          user_id: user.id,
          total,
          status: orderStatus,
          payment_method: chosenMethod,
        })
        .select("id")
        .single();
      if (orderErr) throw orderErr;

      if (hasPostal && shipping_info && typeof shipping_info === "object") {
        const shippingFields = [];
        for (const [label, value] of Object.entries(shipping_info)) {
          if (typeof value === "string" && value.trim()) {
            shippingFields.push({
              order_id: order.id,
              field_label: label,
              encrypted_value: await encryptAES(value.trim()),
            });
          }
        }
        if (shippingFields.length > 0) {
          const { error: sfErr } = await supabase.from("order_shipping_fields").insert(shippingFields);
          if (sfErr) throw sfErr;
        }
      }

      const orderItems: any[] = await Promise.all(cartItems.map(async (item: any) => {
        let variantLabel = item.variant_label;
        if (variantLabel) { try { variantLabel = await decryptAES(variantLabel); } catch {} }
        const pi = productsMap[item.product_id] || {};
        const normalizedLabel = String(variantLabel || "").trim().toLowerCase();
        const matchingVariantCosts = normalizedLabel && pi.reseller_variant_costs
          ? Object.entries(pi.reseller_variant_costs as Record<string, unknown>)
              .filter(([key]) => key.endsWith(`|${normalizedLabel}`))
              .map(([, value]) => Number(value))
              .filter((value) => Number.isFinite(value) && value > 0)
          : [];
        const variantUnitCost = matchingVariantCosts.length === 1 ? matchingVariantCosts[0] : null;
        return {
          order_id: order.id,
          product_id: item.product_id,
          product_name: pi.name || "Produit",
          variant_label: variantLabel,
          quantity: item.quantity,
          price: item.price,
          reseller_source_id: pi.reseller_source_id ?? null,
          reseller_source_label: pi.reseller_source_label ?? null,
          reseller_unit_cost_eur: item.reseller_unit_cost_eur ?? variantUnitCost ?? pi.reseller_unit_cost_eur ?? null,
          reseller_markup_percent: pi.reseller_markup_percent ?? null,
          reseller_supplier_name: pi.reseller_supplier_name ?? null,
        };
      }));

      for (const s of chosenShipping) {
        if (s.price <= 0) continue;
        orderItems.push({
          order_id: order.id,
          product_id: "00000000-0000-0000-0000-000000000000",
          product_name: `Livraison: ${s.title}`,
          variant_label: null,
          quantity: 1,
          price: s.price,
        });
      }

      if (discount > 0 && appliedCoupon) {
        orderItems.push({
          order_id: order.id,
          product_id: "00000000-0000-0000-0000-000000000000",
          product_name: `Coupon: ${appliedCoupon.code}`,
          variant_label: null,
          quantity: 1,
          price: -discount,
        });
      }

      const { error: itemsErr } = await supabase.from("order_items").insert(orderItems);
      if (itemsErr) throw itemsErr;

      // Commande déjà payée (solde) : transmission automatique aux revendeurs.
      if (orderStatus === "payee") {
        await autoForwardPaidOrder(supabase, order.id);
      }

      // Mark gift redemptions as claimed once the order is recorded.
      const claimedRedemptionIds = [...new Set(
        cartItems.filter((i: any) => i.gift_redemption_id).map((i: any) => i.gift_redemption_id),
      )] as string[];
      if (claimedRedemptionIds.length > 0) {
        await supabase
          .from("gift_redemptions")
          .update({ status: "claimed", claimed_at: new Date().toISOString() })
          .in("id", claimedRedemptionIds);
      }

      // Track coupon use only when payment is final (balance). For crypto/PCS, tracked at confirmation.
      if (appliedCoupon && chosenMethod === "balance") {
        await supabase.from("coupon_uses").insert({
          coupon_id: appliedCoupon.id,
          user_id: user.id,
          order_id: order.id,
        });
        await supabase.from("coupons").update({
          uses_count: (appliedCoupon.uses_count || 0) + 1,
        }).eq("id", appliedCoupon.id);
      }

      // For PCS: create support ticket with instructions
      if (chosenMethod === "pcs") {
        const { data: ticket, error: ticketErr } = await supabase
          .from("support_tickets")
          .insert({ order_id: order.id, user_id: user.id })
          .select("id")
          .single();
        if (ticketErr) throw ticketErr;

        const systemMsg = `📸 Paiement PCS de la commande — ${total.toFixed(2)}€\n\n⚠️ Veuillez envoyer vos codes/tickets PCS en PHOTO et/ou en TEXTE dans ce chat.\n\nUn administrateur vérifiera vos codes puis validera votre commande.`;
        const encrypted = await encryptAES(systemMsg);
        await supabase.from("ticket_messages").insert({
          ticket_id: ticket.id,
          sender_id: user.id,
          sender_type: "admin",
          encrypted_content: encrypted,
        });
      }

      // Clear cart in all cases (the order is now the source of truth)
      await supabase.from("cart_items").delete().eq("user_id", user.id);

      notifyAdmin(
        supabase,
        "order_created",
        {
          username: user.username,
          order_id: order.id,
          total: total.toFixed(2),
          items_count: cartItems.length,
        },
        {
          text: chosenMethod === "balance" ? "📦 Voir la commande" : "⏳ Commande en attente",
          url: `${SITE_BASE_URL}/?admin=orders&order=${order.id}`,
        },
      );

      if (chosenMethod === "balance") {
        try {
          const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
          const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
          fetch(`${supabaseUrl}/functions/v1/plugin-api`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${serviceKey}` },
            body: JSON.stringify({
              action: "fire_event",
              event_name: "order.created",
              payload: { order_id: order.id, user_id: user.id, username: user.username, total, items_count: cartItems.length },
            }),
          }).catch(() => {});
        } catch {}
      }

      // Trigger Bitrefill + Kinguin fulfillment when the order is already paid (balance pay).
      if (chosenMethod === "balance") {
        try {
          const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
          const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
          for (const fn of ["bitrefill-fulfill", "kinguin-fulfill"]) {
            fetch(`${supabaseUrl}/functions/v1/${fn}`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "Authorization": `Bearer ${serviceKey}` },
              body: JSON.stringify({ order_id: order.id }),
            }).catch(() => {});
          }
        } catch {}
      }

      return new Response(JSON.stringify({
        success: true,
        order_id: order.id,
        order_total: total,
        new_balance: newBalance,
        payment_method: chosenMethod,
        coupon_id: appliedCoupon?.id || null,
        paypal_ff_email: paypalFFEmail,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // MEETUP CHECKOUT - Create an order with no payment for MEET-UP items, opens a CNI verification ticket
    if (action === "meetup_checkout") {
      // Vérifie que le bouton est activé globalement
      const { data: settings } = await supabase.from("site_settings").select("meetup_ticket_enabled").eq("id", 1).maybeSingle();
      if (settings?.meetup_ticket_enabled === false) {
        return new Response(JSON.stringify({ success: false, error: "La création de ticket de vérification MEET-UP est désactivée" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: cartItems, error: cartErr } = await supabase
        .from("cart_items")
        .select("id, product_id, variant_id, variant_label, quantity, price, selected_product_type")
        .eq("user_id", user.id);
      if (cartErr) throw cartErr;
      if (!cartItems || cartItems.length === 0) {
        return new Response(JSON.stringify({ success: false, error: "Panier vide" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const productIds = [...new Set(cartItems.map((i: any) => i.product_id))];
      const { data: products } = await supabase
        .from("products")
        .select("id, name, product_type, reseller_source_id, reseller_meta")
        .in("id", productIds);
      const mSrcIds = [...new Set((products || []).map((p: any) => p.reseller_source_id).filter(Boolean))];
      const mSrcMap: Record<string, any> = {};
      if (mSrcIds.length > 0) {
        const { data: srcs } = await supabase
          .from("reseller_sources")
          .select("id, label, default_markup_percent")
          .in("id", mSrcIds);
        for (const s of srcs || []) mSrcMap[s.id] = s;
      }
      const productsMap: Record<string, any> = {};
      for (const p of products || []) {
        const meta = (p.reseller_meta || {}) as any;
        const src = p.reseller_source_id ? mSrcMap[p.reseller_source_id] : null;
        const base = {
          product_type: p.product_type,
          reseller_source_id: p.reseller_source_id || null,
          reseller_source_label: src?.label || meta.supplier_label || null,
          reseller_unit_cost_eur: meta.reseller_price != null ? Number(meta.reseller_price) : null,
          reseller_variant_costs:
            meta.variant_costs && typeof meta.variant_costs === "object" ? meta.variant_costs : null,
          reseller_markup_percent:
            meta.markup_percent != null
              ? Number(meta.markup_percent)
              : src?.default_markup_percent != null
                ? Number(src.default_markup_percent)
                : null,
          reseller_supplier_name: meta.supplier_name || null,
        };
        try { productsMap[p.id] = { ...base, name: await decryptAES(p.name) }; }
        catch { productsMap[p.id] = { ...base, name: p.name }; }
      }

      const itemEffectiveType = (i: any): string => {
        if (i.selected_product_type) return i.selected_product_type;
        const types = (productsMap[i.product_id]?.product_type || "").split(",").map((t: string) => t.trim()).filter(Boolean);
        return types[0] || "";
      };

      const allMeetup = cartItems.every((i: any) => {
        const eff = itemEffectiveType(i);
        return eff === "MEET-UP" || eff === "LIVRAISON";
      });
      if (!allMeetup) {
        return new Response(JSON.stringify({ success: false, error: "Cette validation est réservée aux produits MEET-UP / LIVRAISON" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // SECURITY: Recompute prices from authoritative tables (see checkout above).
      {
        const variantIdsAll = [...new Set(cartItems.filter((i: any) => i.variant_id).map((i: any) => i.variant_id))];
        const variantPriceMap: Record<string, number> = {};
        const variantCostMap: Record<string, number> = {};
        if (variantIdsAll.length > 0) {
          const { data: vs } = await supabase
            .from("product_variants")
            .select("id, product_id, group_id, label, price, promo_price")
            .in("id", variantIdsAll);
          const groupIds = [...new Set((vs || []).map((v: any) => v.group_id).filter(Boolean))];
          const groupNames: Record<string, string> = {};
          if (groupIds.length > 0) {
            const { data: groups } = await supabase.from("product_variant_groups").select("id, name").in("id", groupIds);
            for (const group of groups || []) groupNames[group.id] = String(group.name || "").trim().toLowerCase();
          }
          for (const v of vs || []) {
            const base = Number(v.price);
            const promo = v.promo_price != null ? Number(v.promo_price) : null;
            const p = promo != null && Number.isFinite(promo) && promo >= 0 && promo < base ? promo : base;
            variantPriceMap[v.id] = Number.isFinite(p) && p >= 0 ? p : 0;
            const costs = productsMap[v.product_id]?.reseller_variant_costs as Record<string, unknown> | null;
            const cost = Number(costs?.[`${v.group_id ? groupNames[v.group_id] || "" : ""}|${String(v.label || "").trim().toLowerCase()}`]);
            if (Number.isFinite(cost) && cost > 0) variantCostMap[v.id] = cost;
          }
        }
        const productPriceMap: Record<string, number> = {};
        if (productIds.length > 0) {
          const { data: ps } = await supabase
            .from("products")
            .select("id, price")
            .in("id", productIds);
          for (const p of ps || []) {
            const v = Number(p.price);
            productPriceMap[p.id] = Number.isFinite(v) && v >= 0 ? v : 0;
          }
        }
        for (const it of cartItems) {
          const canonical = it.variant_id
            ? variantPriceMap[it.variant_id]
            : productPriceMap[it.product_id];
          if (canonical === undefined) {
            return new Response(JSON.stringify({ success: false, error: "Produit ou variante introuvable" }), {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
          it.price = canonical;
          if (it.variant_id && variantCostMap[it.variant_id] != null) it.reseller_unit_cost_eur = variantCostMap[it.variant_id];
        }
      }

      const total = cartItems.reduce((s: number, i: any) => s + i.price * i.quantity, 0);

      const { data: order, error: orderErr } = await supabase
        .from("orders")
        .insert({ user_id: user.id, total, status: "en_attente", payment_method: "meetup" })
        .select("id")
        .single();
      if (orderErr) throw orderErr;

      const orderItems: any[] = await Promise.all(cartItems.map(async (item: any) => {
        let variantLabel = item.variant_label;
        if (variantLabel) { try { variantLabel = await decryptAES(variantLabel); } catch {} }
        const pi = productsMap[item.product_id] || {};
        const normalizedLabel = String(variantLabel || "").trim().toLowerCase();
        const matchingVariantCosts = normalizedLabel && pi.reseller_variant_costs
          ? Object.entries(pi.reseller_variant_costs as Record<string, unknown>)
              .filter(([key]) => key.endsWith(`|${normalizedLabel}`))
              .map(([, value]) => Number(value))
              .filter((value) => Number.isFinite(value) && value > 0)
          : [];
        const variantUnitCost = matchingVariantCosts.length === 1 ? matchingVariantCosts[0] : null;
        return {
          order_id: order.id,
          product_id: item.product_id,
          product_name: pi.name || "Produit",
          variant_label: variantLabel,
          quantity: item.quantity,
          price: item.price,
          reseller_source_id: pi.reseller_source_id ?? null,
          reseller_source_label: pi.reseller_source_label ?? null,
          reseller_unit_cost_eur: item.reseller_unit_cost_eur ?? variantUnitCost ?? pi.reseller_unit_cost_eur ?? null,
          reseller_markup_percent: pi.reseller_markup_percent ?? null,
          reseller_supplier_name: pi.reseller_supplier_name ?? null,
        };
      }));
      const { error: itemsErr } = await supabase.from("order_items").insert(orderItems);
      if (itemsErr) throw itemsErr;

      // Create the support ticket immediately for CNI verification
      const { data: ticket, error: ticketErr } = await supabase
        .from("support_tickets")
        .insert({ order_id: order.id, user_id: user.id })
        .select("id")
        .single();
      if (ticketErr) throw ticketErr;

      const systemMsg = `🤝 Commande MEET-UP — ${total.toFixed(2)}€\n\n⚠️ Vérification d'identité requise avant validation.\n\nMerci d'envoyer dans ce ticket :\n• 📸 Une photo de votre carte d'identité (recto), lisible et sans floutage\n• 🤳 Une photo de votre visage avec la CNI à côté\n\nUn administrateur examinera votre dossier puis fixera le rendez-vous.`;
      const encrypted = await encryptAES(systemMsg);
      await supabase.from("ticket_messages").insert({
        ticket_id: ticket.id,
        sender_id: user.id,
        sender_type: "admin",
        encrypted_content: encrypted,
      });

      // Clear cart
      await supabase.from("cart_items").delete().eq("user_id", user.id);

      notifyAdmin(
        supabase,
        "order_created",
        { username: user.username, order_id: order.id, total: total.toFixed(2), items_count: cartItems.length },
        { text: "🤝 MEET-UP — vérification CNI", url: `${SITE_BASE_URL}/?admin=orders&order=${order.id}` },
      );

      return new Response(JSON.stringify({
        success: true,
        order_id: order.id,
        ticket_id: ticket.id,
        order_total: total,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // MY ORDERS - User order history
    if (action === "my_orders") {
      // Commandes de l'utilisateur + commandes dont il est participant d'un ticket support.
      const { data: participations } = await supabase
        .from("ticket_participants")
        .select("ticket_id")
        .eq("user_id", user.id);
      let sharedOrderIds: string[] = [];
      const participantTicketIds = (participations || []).map((p: any) => p.ticket_id);
      if (participantTicketIds.length > 0) {
        const { data: sharedTickets } = await supabase
          .from("support_tickets")
          .select("order_id")
          .in("id", participantTicketIds);
        sharedOrderIds = [...new Set((sharedTickets || []).map((t: any) => t.order_id))];
      }

      const orFilter = sharedOrderIds.length > 0
        ? `user_id.eq.${user.id},id.in.(${sharedOrderIds.join(",")})`
        : null;

      let ordersQuery = supabase
        .from("orders")
        .select("id, total, status, created_at, payment_method, user_id")
        .order("created_at", { ascending: false });
      ordersQuery = orFilter ? ordersQuery.or(orFilter) : ordersQuery.eq("user_id", user.id);
      const { data: orders, error: ordersErr } = await ordersQuery;

      if (ordersErr) throw ordersErr;

      const orderIds = (orders || []).map((o: any) => o.id);

      let itemsMap: Record<string, any[]> = {};
      if (orderIds.length > 0) {
        const { data: items } = await supabase
          .from("order_items")
          .select("id, order_id, product_name, variant_label, quantity, price, bitrefill_status, bitrefill_delivery")
          .in("order_id", orderIds);
        for (const item of items || []) {
          // Try to decrypt product_name & variant_label (catalog uses AES); leave as-is if plaintext (e.g. "Livraison: ...", "Coupon: ...")
          let pn = item.product_name;
          if (pn && typeof pn === "string" && pn.includes(":") && !pn.includes(" ")) {
            try { pn = await decryptAES(pn); } catch {}
          }
          let vl = item.variant_label;
          if (vl && typeof vl === "string" && vl.includes(":") && !vl.includes(" ")) {
            try { vl = await decryptAES(vl); } catch {}
          }
          if (!itemsMap[item.order_id]) itemsMap[item.order_id] = [];
          itemsMap[item.order_id].push({ ...item, product_name: pn, variant_label: vl });
        }
      }

      // Fetch tickets for these orders

      let ticketsMap: Record<string, { id: string; status: string }> = {};
      if (orderIds.length > 0) {
        const { data: tickets } = await supabase
          .from("support_tickets")
          .select("id, order_id, status, user_id")
          .in("order_id", orderIds);
        for (const t of tickets || []) {
          if (t.user_id === user.id || participantTicketIds.includes(t.id)) {
            ticketsMap[t.order_id] = { id: t.id, status: t.status };
          }
        }
      }

      const enriched = (orders || []).map((o: any) => ({
        ...o,
        items: itemsMap[o.id] || [],
        ticket: ticketsMap[o.id] || null,
        shared: o.user_id !== user.id,
      }));


      return new Response(JSON.stringify({ success: true, orders: enriched }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // PCS RECHARGE — creates order + ticket + system message
    if (action === "pcs_recharge") {
      const { data: pm } = await supabase.from("payment_methods").select("is_enabled").eq("code", "pcs").maybeSingle();
      if (!pm?.is_enabled) {
        return new Response(JSON.stringify({ success: false, error: "Mode de paiement PCS désactivé" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const amount_eur = parseFloat(body.amount_eur);
      if (!amount_eur || amount_eur < 5 || amount_eur > 10000) {
        return new Response(JSON.stringify({ success: false, error: "Montant invalide (5-10000€)" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Create order with status en_attente
      const { data: order, error: orderErr } = await supabase
        .from("orders")
        .insert({
          user_id: user.id,
          total: amount_eur,
          status: "en_attente",
        })
        .select("id")
        .single();
      if (orderErr) throw orderErr;

      // Create order item
      const { error: itemErr } = await supabase.from("order_items").insert({
        order_id: order.id,
        product_id: "00000000-0000-0000-0000-000000000000",
        product_name: `Rechargement PCS — ${amount_eur.toFixed(2)}€`,
        variant_label: null,
        quantity: 1,
        price: amount_eur,
      });
      if (itemErr) throw itemErr;

      // Create support ticket
      const { data: ticket, error: ticketErr } = await supabase
        .from("support_tickets")
        .insert({ order_id: order.id, user_id: user.id })
        .select("id")
        .single();
      if (ticketErr) throw ticketErr;

      // Add system message instructing user to send PCS codes as photos
      const systemMsg = `📸 Rechargement PCS de ${amount_eur.toFixed(2)}€\n\n⚠️ Veuillez envoyer vos codes/tickets PCS en PHOTO et/ou en TEXTE dans ce chat.\n\nPrenez une photo claire de chaque coupon PCS. Un administrateur vérifiera et créditera votre solde.`;
      const encrypted = await encryptAES(systemMsg);
      await supabase.from("ticket_messages").insert({
        ticket_id: ticket.id,
        sender_id: user.id,
        sender_type: "admin",
        encrypted_content: encrypted,
      });

      // Notify admin
      notifyAdmin(
        supabase,
        "order_created",
        {
          username: user.username,
          order_id: order.id,
          total: amount_eur.toFixed(2),
          items_count: 1,
        },
        {
          text: "💳 Rechargement PCS",
          url: `${SITE_BASE_URL}/?admin=tickets&ticket=${ticket.id}`,
        },
      );

      return new Response(JSON.stringify({ success: true, order_id: order.id }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // PAYPAL F&F PUBLIC INFO - returns merchant email + instructions so users can resume a pending payment.
    if (action === "get_paypal_ff_info") {
      const { data: pps } = await supabase
        .from("paypal_ff_settings")
        .select("paypal_email, instructions, is_active, ipn_only")
        .eq("id", 1)
        .maybeSingle();
      if (!pps?.is_active || !pps?.paypal_email) {
        return new Response(JSON.stringify({ success: false, error: "PayPal F&F n'est pas configuré" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        success: true,
        paypal_ff_email: pps.paypal_email,
        instructions: pps.instructions || null,
        ipn_only: !!pps.ipn_only,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }


    // PAYPAL F&F STATUS POLL - user-side poll to detect auto-verification via IPN.
    if (action === "paypal_ff_check_status") {
      const order_id = String(body.order_id || "").trim();
      if (!order_id) {
        return new Response(JSON.stringify({ success: false, error: "order_id requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: o } = await supabase
        .from("orders")
        .select("id, user_id, status, total, payment_method, paypal_ff_verified_via, paypal_ff_verified_at")
        .eq("id", order_id)
        .maybeSingle();
      if (!o || o.user_id !== user.id) {
        return new Response(JSON.stringify({ success: false, error: "Commande introuvable" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Recovery path: before the DB idempotency fix, PayPal IPN could be VERIFIED
      // but fail on the final order update because the transaction id had already
      // been reserved for the same order. When the buyer comes back, safely replay
      // only those already-verified IPN logs for their own pending order.
      let effectiveOrder = o;
      if (effectiveOrder.status === "en_attente" && effectiveOrder.payment_method === "paypal_ff") {
        const { data: pps } = await supabase
          .from("paypal_ff_settings")
          .select("paypal_email")
          .eq("id", 1)
          .maybeSingle();
        const expectedPaypalEmail = String(pps?.paypal_email || "").trim().toLowerCase();

        const { data: recoverableLogs } = await supabase
          .from("paypal_ipn_logs")
          .select("id, normalized_txn_id, payer_email, receiver_email, mc_gross, mc_currency, payment_status, reason, created_at")
          .eq("matched_order_id", effectiveOrder.id)
          .eq("verification_result", "error")
          .ilike("reason", "update_failed=%")
          .order("created_at", { ascending: false })
          .limit(5);

        const recoverable = (recoverableLogs || []).find((log: any) => {
          const tx = String(log.normalized_txn_id || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
          const receiver = String(log.receiver_email || "").trim().toLowerCase();
          const currency = String(log.mc_currency || "").toUpperCase();
          const amount = Number(log.mc_gross);
          return (
            tx.length >= 8 &&
            log.payment_status === "Completed" &&
            (!currency || currency === "EUR") &&
            amount + 0.01 >= Number(effectiveOrder.total) &&
            !!expectedPaypalEmail &&
            receiver === expectedPaypalEmail
          );
        });

        if (recoverable) {
          const txid = normalizePaypalFFTransactionId(recoverable.normalized_txn_id);
          const amount = Number(recoverable.mc_gross);
          const { data: reserved } = await supabase.rpc("reserve_paypal_ff_transaction_id", {
            _transaction_id: txid,
            _order_id: effectiveOrder.id,
            _user_id: effectiveOrder.user_id,
            _amount_eur: amount,
            _source: "cart-api/paypal_ff_check_status_recovery",
          });

          if (reserved) {
            const { data: updatedOrder, error: recoveryErr } = await supabase
              .from("orders")
              .update({
                status: "payee",
                paypal_ff_transaction_id: txid,
                paypal_ff_payer_email: recoverable.payer_email || null,
                paypal_ff_verified_at: new Date().toISOString(),
                paypal_ff_verified_via: "ipn",
              })
              .eq("id", effectiveOrder.id)
              .eq("status", "en_attente")
              .select("id, user_id, status, total, payment_method, paypal_ff_verified_via, paypal_ff_verified_at")
              .maybeSingle();

            if (!recoveryErr && updatedOrder) {
              effectiveOrder = updatedOrder;
              await supabase.from("paypal_ff_payment_attempts").insert({
                order_id: effectiveOrder.id,
                user_id: effectiveOrder.user_id,
                transaction_id: recoverable.normalized_txn_id,
                normalized_transaction_id: txid,
                payer_email: recoverable.payer_email || null,
                amount_eur: amount,
                status: "approved",
                reason: "ipn_recovered_on_buyer_return",
              }).then(() => {}, () => {});
              await supabase.from("paypal_ipn_logs").insert({
                txn_id: recoverable.normalized_txn_id,
                normalized_txn_id: txid,
                payer_email: recoverable.payer_email || null,
                receiver_email: recoverable.receiver_email || null,
                mc_gross: amount,
                mc_currency: recoverable.mc_currency || null,
                payment_status: recoverable.payment_status || null,
                matched_order_id: effectiveOrder.id,
                verification_result: "approved",
                reason: "recovered_on_buyer_return",
              }).then(() => {}, () => {});
            }
          }
        }
      }

      // If recharge order was just auto-paid via IPN, credit wallet now (idempotent).
      let new_balance: number | null = null;
      if (effectiveOrder.status === "payee" && effectiveOrder.paypal_ff_verified_via === "ipn") {
        // Heuristic: a recharge order has the single placeholder product id.
        const { data: items } = await supabase
          .from("order_items")
          .select("product_id, price")
          .eq("order_id", effectiveOrder.id);
        const isRecharge = (items || []).every((it: any) => it.product_id === "00000000-0000-0000-0000-000000000000");
        if (isRecharge) {
          // Check if already credited by looking at a marker in attempts (status='credited')
          const { data: existing } = await supabase
            .from("paypal_ff_payment_attempts")
            .select("id")
            .eq("order_id", effectiveOrder.id)
            .eq("status", "credited")
            .limit(1);
          if (!existing || existing.length === 0) {
            const { data: u } = await supabase
              .from("app_users")
              .select("balance_eur")
              .eq("id", user.id)
              .maybeSingle();
            const newBal = Number(u?.balance_eur || 0) + Number(effectiveOrder.total);
            await supabase.from("app_users").update({ balance_eur: newBal }).eq("id", user.id);
            await supabase.from("paypal_ff_payment_attempts").insert({
              order_id: effectiveOrder.id,
              user_id: user.id,
              transaction_id: "IPN_CREDIT",
              normalized_transaction_id: "IPNCREDIT" + effectiveOrder.id.replace(/-/g, "").slice(0, 8).toUpperCase(),
              amount_eur: effectiveOrder.total,
              status: "credited",
              reason: "wallet_credit_after_ipn",
            });
            new_balance = newBal;
          }
        }
      }
      return new Response(JSON.stringify({
        success: true,
        status: effectiveOrder.status,
        verified_via: effectiveOrder.paypal_ff_verified_via || null,
        verified_at: effectiveOrder.paypal_ff_verified_at || null,
        new_balance,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // PAYPAL F&F RECHARGE - Creates an en_attente order; user then submits txid via verify_paypal_ff_payment.
    if (action === "paypal_ff_recharge") {
      const { data: pps } = await supabase
        .from("paypal_ff_settings")
        .select("paypal_email, is_active, min_amount, max_amount")
        .eq("id", 1)
        .maybeSingle();
      if (!pps?.is_active || !pps?.paypal_email) {
        return new Response(JSON.stringify({ success: false, error: "PayPal F&F n'est pas configuré" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const amount_eur = parseFloat(body.amount_eur);
      const minAmt = Number(pps.min_amount) || 5;
      const maxAmt = Number(pps.max_amount) || 10000;
      if (!amount_eur || amount_eur < minAmt || amount_eur > maxAmt) {
        return new Response(JSON.stringify({ success: false, error: `Montant invalide (${minAmt}-${maxAmt}€)` }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: order, error: orderErr } = await supabase
        .from("orders")
        .insert({
          user_id: user.id,
          total: amount_eur,
          status: "en_attente",
          payment_method: "paypal_ff",
        })
        .select("id")
        .single();
      if (orderErr) throw orderErr;

      await supabase.from("order_items").insert({
        order_id: order.id,
        product_id: "00000000-0000-0000-0000-000000000000",
        product_name: `Rechargement PayPal F&F — ${amount_eur.toFixed(2)}€`,
        variant_label: null,
        quantity: 1,
        price: amount_eur,
      });

      return new Response(JSON.stringify({
        success: true,
        order_id: order.id,
        amount_eur,
        paypal_ff_email: pps.paypal_email,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // PAYPAL F&F VERIFY - User submits PayPal txid + email/name; if accepted, marks order as paid
    // (and credits wallet if the order is a recharge).
    if (action === "verify_paypal_ff_payment") {
      // Block manual verification entirely when admin enabled ipn_only mode (security).
      const { data: ppsCfg } = await supabase
        .from("paypal_ff_settings")
        .select("ipn_only")
        .eq("id", 1)
        .maybeSingle();
      if (ppsCfg?.ipn_only) {
        return new Response(JSON.stringify({
          success: false,
          error: "La validation manuelle est désactivée. Le paiement sera détecté automatiquement par PayPal (IPN).",
        }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const order_id = String(body.order_id || "").trim();
      const raw_txid = String(body.transaction_id || "");
      const payer_email = String(body.payer_email || "").trim().toLowerCase();
      const payer_name = String(body.payer_name || "").trim();
      const raw_amount = body.transaction_amount;
      const raw_date = String(body.transaction_date || "").trim();
      if (!order_id) {
        return new Response(JSON.stringify({ success: false, error: "order_id requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (!payer_email && !payer_name) {
        return new Response(JSON.stringify({ success: false, error: "Email ou nom PayPal requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const txAmount = Number(raw_amount);
      if (!Number.isFinite(txAmount) || txAmount <= 0) {
        return new Response(JSON.stringify({ success: false, error: "Montant de la transaction requis" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const txDate = raw_date ? new Date(raw_date) : null;
      if (!txDate || isNaN(txDate.getTime())) {
        return new Response(JSON.stringify({ success: false, error: "Date de la transaction requise" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const txid = normalizePaypalFFTransactionId(raw_txid);
      if (!isValidPaypalFFTransactionId(txid)) {
        return new Response(JSON.stringify({ success: false, error: PAYPAL_FF_INVALID_FORMAT_MESSAGE }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: order, error: orderFetchErr } = await supabase
        .from("orders")
        .select("id, user_id, total, status, payment_method, created_at")
        .eq("id", order_id)
        .maybeSingle();
      if (orderFetchErr || !order) {
        return new Response(JSON.stringify({ success: false, error: "Commande introuvable" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (order.user_id !== user.id) {
        return new Response(JSON.stringify({ success: false, error: "Accès refusé" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (order.payment_method !== "paypal_ff") {
        return new Response(JSON.stringify({ success: false, error: "Cette commande n'utilise pas PayPal F&F" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (order.status !== "en_attente") {
        return new Response(JSON.stringify({ success: false, error: "Cette commande n'est plus en attente de paiement" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Anti-fraud: amount must cover the order total (1 cent tolerance for rounding).
      const orderTotal = Number(order.total);
      if (txAmount + 0.01 < orderTotal) {
        return new Response(JSON.stringify({
          success: false,
          error: `Le montant de la transaction (${txAmount.toFixed(2)} €) est inférieur au montant de la commande (${orderTotal.toFixed(2)} €).`,
        }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      // Anti-fraud: transaction date must be at or after the order creation
      // (60s tolerance for clock skew between PayPal and server).
      const orderCreatedAt = new Date(order.created_at).getTime();
      if (txDate.getTime() + 60_000 < orderCreatedAt) {
        return new Response(JSON.stringify({
          success: false,
          error: "La date de la transaction PayPal est antérieure à la commande. Veuillez fournir l'ID d'un paiement effectué pour cette commande.",
        }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      // Reject dates in the far future too (clock manipulation).
      if (txDate.getTime() > Date.now() + 24 * 60 * 60_000) {
        return new Response(JSON.stringify({
          success: false,
          error: "La date de la transaction est invalide.",
        }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }


      // Log attempt (best-effort, ignore errors)
      await supabase.from("paypal_ff_payment_attempts").insert({
        user_id: user.id,
        order_id: order.id,
        transaction_id: raw_txid,
        normalized_transaction_id: txid,
        payer_email: payer_email || null,
        payer_name: payer_name || null,
        amount_eur: txAmount,
        status: "approved",
      }).then(() => {}, () => {});


      // Reserve transaction id in global registry (anti-replay across all orders, forever).
      const { data: reserved, error: reserveErr } = await supabase.rpc("reserve_paypal_ff_transaction_id", {
        _transaction_id: txid,
        _order_id: order.id,
        _user_id: user.id,
        _amount_eur: order.total,
        _source: "cart-api/verify_paypal_ff_payment",
      });
      if (reserveErr) {
        if (isPaypalFFDuplicateError(reserveErr)) {
          return new Response(JSON.stringify({ success: false, error: PAYPAL_FF_DUPLICATE_MESSAGE }), {
            status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        throw reserveErr;
      }
      if (reserved === false) {
        // Reservation returned false → either malformed or already used.
        return new Response(JSON.stringify({ success: false, error: PAYPAL_FF_DUPLICATE_MESSAGE }), {
          status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Mark order as paid (trigger enforces uniqueness of paypal_ff_transaction_id on orders table too).
      const { error: updateErr } = await supabase
        .from("orders")
        .update({
          status: "payee",
          paypal_ff_transaction_id: txid,
          paypal_ff_payer_email: payer_email || null,
          paypal_ff_payer_name: payer_name || null,
          paypal_ff_verified_at: new Date().toISOString(),
        })
        .eq("id", order.id);
      if (updateErr) {
        if (isPaypalFFDuplicateError(updateErr)) {
          return new Response(JSON.stringify({ success: false, error: PAYPAL_FF_DUPLICATE_MESSAGE }), {
            status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        throw updateErr;
      }

      // If this is a wallet recharge order, credit balance immediately.
      const { data: items } = await supabase
        .from("order_items")
        .select("product_id, product_name, price")
        .eq("order_id", order.id);
      const isRecharge =
        (items || []).length === 1 &&
        items![0].product_id === "00000000-0000-0000-0000-000000000000" &&
        String(items![0].product_name || "").startsWith("Rechargement PayPal F&F");

      let new_balance: number | null = null;
      if (isRecharge) {
        const { data: u } = await supabase.from("app_users").select("balance").eq("id", user.id).maybeSingle();
        const balance = Number(u?.balance || 0) + Number(order.total);
        new_balance = balance;
        await supabase.from("app_users").update({ balance }).eq("id", user.id);
        await supabase.from("orders").update({ status: "payee" }).eq("id", order.id);
      }

      // Commande payée (PayPal F&F) : transmission automatique aux revendeurs.
      if (!isRecharge) {
        await autoForwardPaidOrder(supabase, order.id);
      }

      // Notify admin
      notifyAdmin(
        supabase,
        "order_created",
        {
          username: user.username,
          order_id: order.id,
          total: Number(order.total).toFixed(2),
          items_count: (items || []).length,
        },
        {
          text: isRecharge ? "💳 Rechargement PayPal F&F" : "📦 Commande payée (PayPal F&F)",
          url: `${SITE_BASE_URL}/?admin=${isRecharge ? "transactions" : "orders"}&order=${order.id}`,
        },
      );

      return new Response(JSON.stringify({
        success: true,
        order_id: order.id,
        new_balance,
        is_recharge: isRecharge,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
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
