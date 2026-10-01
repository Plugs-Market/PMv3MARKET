// API MCP administrateur : accès réservé au serveur MCP (secret interne) et
// authentifié exclusivement par OAuth 2.1 (compte listé dans mcp_oauth_admins).
// Toute action est journalisée dans mcp_audit_log et limitée en débit.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { encryptAES, decryptAES } from "../_shared/aes.ts";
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

    // --- Garde 1 : seul le serveur MCP (fonction `mcp`) peut appeler cette API ---
    const internalSecret = (Deno.env.get("MCP_INTERNAL_SECRET") || "").trim();
    if (!internalSecret) return json({ error: "Serveur MCP non configuré" }, 503);
    const providedInternal = (req.headers.get("x-mcp-internal") || "").trim();
    if (providedInternal.length !== internalSecret.length || providedInternal !== internalSecret) {
      return json({ error: "Appel non autorisé" }, 401);
    }

    // --- Garde 2 : authentification OAuth 2.1 obligatoire (aucune clé d'API) ---
    const oauthToken = typeof body?.oauth_token === "string" ? body.oauth_token.trim() : "";
    if (!oauthToken) return json({ error: "Authentification OAuth 2.1 requise" }, 401);

    const { data: userData, error: authErr } = await supabase.auth.getUser(oauthToken);
    const authUser = userData?.user;
    const email = authUser?.email?.trim().toLowerCase() || "";
    if (authErr || !authUser || !email) return json({ error: "Jeton OAuth invalide ou expiré" }, 401);
    if (authUser.email_confirmed_at == null && authUser.confirmed_at == null) {
      return json({ error: "Adresse e-mail non confirmée" }, 403);
    }

    const { data: allowed } = await supabase
      .from("mcp_oauth_admins")
      .select("id, email")
      .eq("email", email)
      .maybeSingle();
    if (!allowed) {
      return json({ error: "Compte OAuth non autorisé pour l'administration MCP" }, 403);
    }

    const key = { name: `oauth:${email}`, scopes: ["products:read", "products:write", "admin:full"] };

    // --- Garde 3 : limitation de débit (120 actions / minute / compte) ---
    const sinceIso = new Date(Date.now() - 60_000).toISOString();
    const { count: recentCount } = await supabase
      .from("mcp_audit_log")
      .select("id", { count: "exact", head: true })
      .eq("actor_email", email)
      .gte("created_at", sinceIso);
    if ((recentCount || 0) >= 120) {
      return json({ error: "Trop de requêtes, réessayez dans une minute" }, 429);
    }

    // --- Garde 4 : journalisation d'audit de chaque appel admin ---
    const auditTarget = String(
      body?.function || body?.product_id || body?.user_id || body?.username || "",
    ).slice(0, 200);
    await supabase.from("mcp_audit_log").insert({
      actor_email: email,
      action: action.slice(0, 80),
      target: auditTarget || null,
      ip: (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 60) || null,
    });

    if (action === "whoami") {
      return json({ success: true, account: key.name, scopes: key.scopes });
    }


    if (action === "list_products") {
      const limit = Math.min(Math.max(Number(body?.limit) || 50, 1), 200);
      const offset = Math.max(Number(body?.offset) || 0, 0);
      const q = sanitize(body?.query, 120).toLowerCase();
      const sortField = ["created_at", "name", "price", "sort_order"].includes(String(body?.sort_by))
        ? String(body?.sort_by)
        : "created_at";
      const desc = String(body?.sort_order || "desc").toLowerCase() !== "asc";
      const categoryId = sanitize(body?.category_id, 60);
      const subcategoryId = sanitize(body?.subcategory_id, 60);
      const productType = sanitize(body?.product_type, 60);
      const priceMin = body?.price_min !== undefined ? Number(body.price_min) : null;
      const priceMax = body?.price_max !== undefined ? Number(body.price_max) : null;
      const createdAfter = sanitize(body?.created_after, 40);
      const createdBefore = sanitize(body?.created_before, 40);

      let query = supabase
        .from("products")
        .select(
          "id, name, price, is_active, is_pinned, product_type, image_url, sort_order, created_at, reseller_source_id",
        );
      if (typeof body?.is_active === "boolean") query = query.eq("is_active", body.is_active);
      if (typeof body?.is_pinned === "boolean") query = query.eq("is_pinned", body.is_pinned);
      if (productType) query = query.eq("product_type", productType);
      if (priceMin !== null && Number.isFinite(priceMin)) query = query.gte("price", priceMin);
      if (priceMax !== null && Number.isFinite(priceMax)) query = query.lte("price", priceMax);
      if (createdAfter && !Number.isNaN(Date.parse(createdAfter))) {
        query = query.gte("created_at", new Date(createdAfter).toISOString());
      }
      if (createdBefore && !Number.isNaN(Date.parse(createdBefore))) {
        query = query.lte("created_at", new Date(createdBefore).toISOString());
      }
      // Le nom est chiffré : le tri par nom se fait après déchiffrement.
      if (sortField !== "name") query = query.order(sortField, { ascending: !desc });
      else query = query.order("created_at", { ascending: false });

      const { data: rows, error } = await query.limit(1000);
      if (error) throw error;

      let list = rows || [];

      // Filtres par menu / sous-menu (tables de liaison).
      if (categoryId) {
        const { data: pc } = await supabase
          .from("product_categories")
          .select("product_id")
          .eq("category_id", categoryId);
        const ids = new Set((pc || []).map((r: any) => r.product_id));
        list = list.filter((p: any) => ids.has(p.id));
      }
      if (subcategoryId) {
        const { data: ps } = await supabase
          .from("product_subcategories")
          .select("product_id")
          .eq("subcategory_id", subcategoryId);
        const ids = new Set((ps || []).map((r: any) => r.product_id));
        list = list.filter((p: any) => ids.has(p.id));
      }

      const decrypted = await Promise.all(
        list.map(async (p: any) => ({ ...p, name: await decryptAES(p.name || "") })),
      );
      let filtered = decrypted.filter((p) => (q ? String(p.name).toLowerCase().includes(q) : true));
      if (sortField === "name") {
        filtered = filtered.sort((a, b) =>
          desc
            ? String(b.name).localeCompare(String(a.name), "fr")
            : String(a.name).localeCompare(String(b.name), "fr"),
        );
      }

      const total = filtered.length;
      const products = filtered.slice(offset, offset + limit);
      return json({
        success: true,
        count: products.length,
        total,
        offset,
        limit,
        sort_by: sortField,
        sort_order: desc ? "desc" : "asc",
        products,
      });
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
      if (body?.product_type !== undefined) {
        const pt = sanitize(body.product_type, 40);
        if (pt) updates.product_type = pt;
      }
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

    // --- Médias : upload d'une image produit (base64 ou URL distante) ---
    if (action === "upload_image") {
      // Détection du vrai format via les magic bytes (les clients MCP se trompent souvent de MIME)
      const sniff = (b: Uint8Array): { mime: string; ext: string } | null => {
        if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
        if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
        if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { mime: "image/gif", ext: "gif" };
        if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { mime: "image/webp", ext: "webp" };
        if (b.length > 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return { mime: "image/avif", ext: "avif" };
        const head = new TextDecoder().decode(b.slice(0, 300)).trim().toLowerCase();
        if (head.startsWith("<?xml") || head.startsWith("<svg")) return { mime: "image/svg+xml", ext: "svg" };
        return null;
      };

      const rawName = sanitize(body?.file_name, 120) || "image";
      let safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
      let bytes: Uint8Array | null = null;
      let contentType = (sanitize(body?.content_type, 80) || "").split(";")[0].trim().toLowerCase();

      const rawB64 = typeof body?.image_base64 === "string" ? body.image_base64 : "";
      const rawUrl = typeof body?.source_url === "string" ? body.source_url.trim() : "";

      const decodeB64 = (input: string): Uint8Array | null => {
        // Nettoyage : data-URL, espaces/retours ligne, base64url, padding manquant
        let b64 = input.trim();
        const dataMatch = b64.match(/^data:([^;,]+)?(;[^,]*)?,/i);
        if (dataMatch) {
          if (dataMatch[1] && /^image\//i.test(dataMatch[1])) contentType = contentType || dataMatch[1].toLowerCase();
          b64 = b64.slice(dataMatch[0].length);
        }
        b64 = b64.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
        b64 = b64.replace(/[^A-Za-z0-9+/=]/g, "");
        b64 = b64.replace(/=+$/, "");
        const pad = b64.length % 4;
        if (pad === 1) return null;
        if (pad) b64 += "=".repeat(4 - pad);
        try {
          const bin = atob(b64);
          const out = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
          return out;
        } catch {
          return null;
        }
      };

      if (rawB64.trim()) {
        bytes = decodeB64(rawB64);
        if (!bytes) return json({ error: "image_base64 invalide : fournissez le contenu du fichier encodé en base64 (data-URL acceptée), ou utilisez source_url." }, 400);
      } else if (rawUrl) {
        // data-URL passée par erreur dans source_url
        if (/^data:/i.test(rawUrl)) {
          bytes = decodeB64(rawUrl);
          if (!bytes) return json({ error: "data-URL invalide" }, 400);
        } else {
          let url: URL;
          try { url = new URL(rawUrl); } catch { return json({ error: "source_url invalide (URL absolue https attendue)" }, 400); }
          if (url.protocol !== "https:") return json({ error: "source_url doit être en https" }, 400);
          let res: Response;
          try {
            res = await fetch(url.toString(), {
              redirect: "follow",
              headers: {
                // Certains CDN (dont les liens de fichiers de chat) refusent les clients sans UA/Accept
                "user-agent": "Mozilla/5.0 (compatible; PMV2-MCP/1.0)",
                accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
              },
            });
          } catch (e) {
            return json({ error: `Téléchargement impossible : ${(e as Error).message}. L'URL doit être publiquement accessible (les liens temporaires de fichiers de chat ne le sont pas) : envoyez plutôt image_base64.` }, 400);
          }
          if (!res.ok) {
            return json({ error: `Téléchargement impossible [${res.status}]. Si l'image provient d'un fichier joint à la conversation, envoyez son contenu via image_base64.` }, 400);
          }
          const buf = new Uint8Array(await res.arrayBuffer());
          if (buf.byteLength > 15_000_000) return json({ error: "Image trop volumineuse (max 15 Mo)" }, 400);
          bytes = buf;
          const headerType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
          if (!contentType && /^image\//.test(headerType)) contentType = headerType;
          if (!body?.file_name) {
            const urlName = url.pathname.split("/").pop() || "";
            if (urlName) safeName = urlName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
          }
        }
      } else {
        return json({ error: "image_base64 ou source_url requis" }, 400);
      }

      if (!bytes || bytes.byteLength === 0) return json({ error: "Image vide" }, 400);
      if (bytes.byteLength > 15_000_000) return json({ error: "Image trop volumineuse (max 15 Mo)" }, 400);

      const detected = sniff(bytes);
      if (!detected) {
        return json({ error: "Le fichier fourni n'est pas une image reconnue (png, jpeg, gif, webp, avif ou svg). Vérifiez que le contenu base64 correspond bien au fichier image d'origine." }, 400);
      }
      // On fait toujours confiance aux magic bytes plutôt qu'au MIME annoncé
      contentType = detected.mime;

      // Extension cohérente avec le format réel
      const base = safeName.replace(/\.[a-zA-Z0-9]{1,5}$/, "") || "image";
      safeName = `${base}.${detected.ext}`;

      const path = `images/${crypto.randomUUID()}-${safeName}`;
      const up = await supabase.storage
        .from("product-images")
        .upload(path, bytes, { contentType, upsert: false, cacheControl: "31536000, immutable" });
      if (up.error) return json({ error: up.error.message }, 500);
      const { data: pub } = supabase.storage.from("product-images").getPublicUrl(path);
      return json({ success: true, url: pub.publicUrl, path, size: bytes.byteLength, content_type: contentType });
    }


    // --- Images d'un produit : remplacer / ajouter / retirer ---
    if (action === "set_product_images") {
      const id = sanitize(body?.product_id, 60);
      if (!id) return json({ error: "product_id manquant" }, 400);
      const { data: prod } = await supabase
        .from("products").select("id, image_url, image_urls, image_group_ids").eq("id", id).maybeSingle();
      if (!prod) return json({ error: "Produit introuvable" }, 404);

      const rejected: string[] = [];
      const clean = (arr: unknown): string[] => {
        if (!Array.isArray(arr)) return [];
        const out: string[] = [];
        for (const raw of arr) {
          if (typeof raw !== "string") continue;
          const u = raw.trim();
          if (!u) continue;
          if (/^https?:\/\//i.test(u)) { out.push(u); continue; }
          // Chemin de stockage renvoyé par admin_upload_image → URL publique
          if (/^[\w./-]+\.(png|jpe?g|gif|webp|avif|svg)$/i.test(u)) {
            const { data: pub } = supabase.storage.from("product-images").getPublicUrl(u.replace(/^\/+/, ""));
            if (pub?.publicUrl) { out.push(pub.publicUrl); continue; }
          }
          rejected.push(u);
        }
        return out;
      };

      let images: string[] = Array.isArray(prod.image_urls) ? [...(prod.image_urls as string[])] : [];
      if (images.length === 0 && prod.image_url) images = [prod.image_url as string];

      const mode = sanitize(body?.mode, 20) || "replace";
      const incoming = clean(body?.image_urls);
      if (rejected.length) {
        return json({ error: `URL(s) d'image invalide(s) : ${rejected.slice(0, 3).join(", ")}. Utilisez d'abord admin_upload_image pour obtenir une URL publique.` }, 400);
      }
      if (mode === "append") images = [...images, ...incoming];
      else if (mode === "remove") {
        const rm = new Set(incoming);
        images = images.filter((u) => !rm.has(u));
      } else images = incoming;


      images = [...new Set(images)].slice(0, 10);

      const primary = typeof body?.primary_image_url === "string" && images.includes(body.primary_image_url.trim())
        ? body.primary_image_url.trim()
        : images[0] || null;
      const ordered = primary ? [primary, ...images.filter((u) => u !== primary)] : images;

      const { error } = await supabase.from("products").update({
        image_urls: ordered,
        image_url: ordered[0] || null,
        image_group_ids: new Array(ordered.length).fill(""),
      }).eq("id", id);
      if (error) throw error;
      return json({ success: true, image_url: ordered[0] || null, image_urls: ordered });
    }

    // --- Création complète d'un produit ---
    if (action === "create_product") {
      const name = sanitize(body?.name, 200);
      if (!name) return json({ error: "name requis" }, 400);
      const desc = sanitize(body?.description, 5000);
      const price = Number(body?.price);
      const imgs = (Array.isArray(body?.image_urls) ? body.image_urls : [])
        .filter((u: unknown): u is string => typeof u === "string" && /^https?:\/\//.test(u))
        .slice(0, 10);
      const { data: maxOrder } = await supabase
        .from("products").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();

      const { data: created, error } = await supabase.from("products").insert({
        name: await encryptAES(name),
        description: desc ? await encryptAES(desc) : null,
        price: Number.isFinite(price) && price >= 0 ? price : 0,
        image_url: imgs[0] || null,
        image_urls: imgs,
        image_group_ids: new Array(imgs.length).fill(""),
        product_type: sanitize(body?.product_type, 40) || "MEET-UP",
        is_active: body?.is_active !== false,
        is_pinned: !!body?.is_pinned,
        sort_order: (maxOrder?.sort_order ?? 0) + 1,
      }).select("id").single();
      if (error) throw error;
      const productId = created.id as string;

      const catIds = (Array.isArray(body?.category_ids) ? body.category_ids : [])
        .filter((c: unknown): c is string => typeof c === "string" && !!c);
      if (catIds.length) {
        await supabase.from("product_categories")
          .insert(catIds.map((cid) => ({ product_id: productId, category_id: cid })));
      }
      const subIds = (Array.isArray(body?.subcategory_ids) ? body.subcategory_ids : [])
        .filter((c: unknown): c is string => typeof c === "string" && !!c);
      if (subIds.length) {
        await supabase.from("product_subcategories")
          .insert(subIds.map((sid) => ({ product_id: productId, subcategory_id: sid })));
      }
      if (Array.isArray(body?.variants) && body.variants.length) {
        const rows = body.variants
          .map((v: any, i: number) => ({
            product_id: productId,
            label: sanitize(v?.label, 120),
            price: Number(v?.price),
            promo_price: v?.promo_price === undefined || v?.promo_price === null ? null : Number(v.promo_price),
            sort_order: i,
          }))
          .filter((v: any) => v.label && Number.isFinite(v.price) && v.price >= 0);
        if (rows.length) await supabase.from("product_variants").insert(rows);
      }
      return json({ success: true, product_id: productId });
    }

    // --- Remplacement complet des déclinaisons ---
    if (action === "set_variants") {
      const id = sanitize(body?.product_id, 60);
      if (!id) return json({ error: "product_id manquant" }, 400);
      const { data: prod } = await supabase.from("products").select("id").eq("id", id).maybeSingle();
      if (!prod) return json({ error: "Produit introuvable" }, 404);
      const rows = (Array.isArray(body?.variants) ? body.variants : [])
        .map((v: any, i: number) => ({
          product_id: id,
          label: sanitize(v?.label, 120),
          price: Number(v?.price),
          promo_price: v?.promo_price === undefined || v?.promo_price === null ? null : Number(v.promo_price),
          sort_order: i,
        }))
        .filter((v: any) => v.label && Number.isFinite(v.price) && v.price >= 0);
      await supabase.from("product_variants").delete().eq("product_id", id);
      if (rows.length) {
        const { error } = await supabase.from("product_variants").insert(rows);
        if (error) throw error;
      }
      return json({ success: true, count: rows.length });
    }

    // --- Suppression d'un produit ---
    if (action === "delete_product") {
      const id = sanitize(body?.product_id, 60);
      if (!id) return json({ error: "product_id manquant" }, 400);
      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) throw error;
      return json({ success: true });
    }

    // --- Catégories / sous-catégories (pour rattacher un produit) ---
    if (action === "list_categories") {
      const { data: cats } = await supabase
        .from("categories").select("id, name, sort_order").order("sort_order", { ascending: true });
      const { data: subs } = await supabase
        .from("subcategories").select("id, category_id, name, sort_order").order("sort_order", { ascending: true });
      const categories = await Promise.all((cats || []).map(async (c: any) => ({
        id: c.id,
        name: await decryptAES(c.name || ""),
        subcategories: await Promise.all(
          (subs || []).filter((s: any) => s.category_id === c.id)
            .map(async (s: any) => ({ id: s.id, name: await decryptAES(s.name || "") })),
        ),
      })));
      return json({ success: true, categories });
    }

    // --- Catégories d'un produit ---
    if (action === "set_product_categories") {
      const id = sanitize(body?.product_id, 60);
      if (!id) return json({ error: "product_id manquant" }, 400);
      if (Array.isArray(body?.category_ids)) {
        await supabase.from("product_categories").delete().eq("product_id", id);
        const rows = body.category_ids
          .filter((c: unknown): c is string => typeof c === "string" && !!c)
          .map((cid: string) => ({ product_id: id, category_id: cid }));
        if (rows.length) await supabase.from("product_categories").insert(rows);
      }
      if (Array.isArray(body?.subcategory_ids)) {
        await supabase.from("product_subcategories").delete().eq("product_id", id);
        const rows = body.subcategory_ids
          .filter((c: unknown): c is string => typeof c === "string" && !!c)
          .map((sid: string) => ({ product_id: id, subcategory_id: sid }));
        if (rows.length) await supabase.from("product_subcategories").insert(rows);
      }
      return json({ success: true });
    }

    // ================= Profils utilisateurs =================
    const safeDecrypt = async (v: unknown): Promise<string | null> => {
      if (!v || typeof v !== "string") return null;
      try { return await decryptAES(v); } catch { return v; }
    };

    if (action === "list_app_users") {
      const q = sanitize(body?.query, 120).toLowerCase();
      const limit = Math.min(Math.max(Number(body?.limit) || 50, 1), 200);
      const { data: rows, error } = await supabase
        .from("app_users")
        .select("id, username, grade, grades, telegram_id, balance_eur, created_at")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      const users = (rows || [])
        .filter((u: any) => (q ? String(u.username || "").toLowerCase().includes(q) || String(u.id) === q : true))
        .slice(0, limit)
        .map((u: any) => ({
          id: u.id,
          username: u.username,
          grades: u.grades?.length ? u.grades : u.grade ? [u.grade] : ["membre"],
          balance_eur: Number(u.balance_eur || 0),
          telegram_id: u.telegram_id ?? null,
          created_at: u.created_at,
        }));
      return json({ success: true, count: users.length, users });
    }

    if (action === "get_app_user") {
      const uid = sanitize(body?.user_id, 60);
      const uname = sanitize(body?.username, 120);
      if (!uid && !uname) return json({ error: "user_id ou username requis" }, 400);
      let query = supabase
        .from("app_users")
        .select("id, username, grade, grades, telegram_id, balance_eur, created_at, last_ip, last_ip_at, last_user_agent, is_banned, ban_reason, ban_until");
      query = uid ? query.eq("id", uid) : query.ilike("username", uname);
      const { data: u, error } = await query.maybeSingle();
      if (error) throw error;
      if (!u) return json({ error: "Utilisateur introuvable" }, 404);

      const { data: discord } = await supabase
        .from("discord_verified_users")
        .select("discord_id, discord_username, discord_global_name, last_verified_at")
        .eq("app_user_id", u.id)
        .maybeSingle();

      const sessionLimit = Math.min(Math.max(Number(body?.session_limit) || 20, 1), 200);
      const { data: sessRows } = await supabase
        .from("user_session_history")
        .select("id, ip_encrypted, user_agent_encrypted, first_seen_at, last_seen_at, seen_count, visitor_uid, fp_combined_hash, device_hash")
        .eq("user_id", u.id)
        .order("last_seen_at", { ascending: false })
        .limit(sessionLimit);

      const sessions = await Promise.all((sessRows || []).map(async (r: any) => ({
        id: r.id,
        ip: await safeDecrypt(r.ip_encrypted),
        user_agent: await safeDecrypt(r.user_agent_encrypted),
        first_seen_at: r.first_seen_at,
        last_seen_at: r.last_seen_at,
        seen_count: r.seen_count,
        visitor_uid: r.visitor_uid ?? null,
        fp_combined_hash: r.fp_combined_hash ?? null,
        device_hash: r.device_hash ?? null,
      })));

      return json({
        success: true,
        user: {
          id: u.id,
          username: u.username,
          grades: u.grades?.length ? u.grades : u.grade ? [u.grade] : ["membre"],
          balance_eur: Number(u.balance_eur || 0),
          telegram_id: u.telegram_id ?? null,
          discord: discord
            ? {
                discord_id: discord.discord_id,
                username: discord.discord_username,
                global_name: discord.discord_global_name,
                last_verified_at: discord.last_verified_at,
              }
            : null,
          created_at: u.created_at,
          is_banned: !!u.is_banned,
          ban_reason: u.ban_reason ?? null,
          ban_until: u.ban_until ?? null,
          last_ip: await safeDecrypt(u.last_ip),
          last_ip_at: u.last_ip_at ?? null,
          last_user_agent: await safeDecrypt(u.last_user_agent),
          sessions,
        },
      });
    }

    if (action === "set_user_balance") {
      const uid = sanitize(body?.user_id, 60);
      const raw = body?.balance_eur;
      const delta = body?.delta_eur;
      if (!uid) return json({ error: "user_id manquant" }, 400);
      const { data: cur } = await supabase
        .from("app_users").select("id, balance_eur").eq("id", uid).maybeSingle();
      if (!cur) return json({ error: "Utilisateur introuvable" }, 404);
      let next: number;
      if (raw !== undefined && raw !== null && Number.isFinite(Number(raw))) next = Number(raw);
      else if (delta !== undefined && delta !== null && Number.isFinite(Number(delta))) next = Number(cur.balance_eur || 0) + Number(delta);
      else return json({ error: "balance_eur ou delta_eur requis" }, 400);
      next = Math.round(Math.max(0, next) * 100) / 100;
      const { error } = await supabase.from("app_users").update({ balance_eur: next }).eq("id", uid);
      if (error) throw error;
      return json({ success: true, user_id: uid, previous_balance_eur: Number(cur.balance_eur || 0), balance_eur: next });
    }

    if (action === "set_user_grades") {
      const uid = sanitize(body?.user_id, 60);
      if (!uid) return json({ error: "user_id manquant" }, 400);
      if (!Array.isArray(body?.grades)) return json({ error: "grades doit être une liste" }, 400);
      const cleaned = Array.from(new Set(
        (body.grades as unknown[])
          .filter((g): g is string => typeof g === "string" && g.trim().length > 0)
          .map((g) => sanitize(g, 40)),
      ));
      const finalGrades = cleaned.length ? cleaned : ["membre"];
      if (!finalGrades.includes("Admin")) {
        const { data: target } = await supabase
          .from("app_users").select("grade, grades").eq("id", uid).maybeSingle();
        if (!target) return json({ error: "Utilisateur introuvable" }, 404);
        const wasAdmin = target.grade === "Admin" || (target.grades || []).includes("Admin");
        if (wasAdmin) {
          const { count } = await supabase
            .from("app_users").select("*", { count: "exact", head: true }).eq("grade", "Admin");
          if ((count ?? 0) <= 1) return json({ error: "Impossible de retirer le dernier administrateur" }, 400);
        }
      }
      const { error } = await supabase.from("app_users").update({ grades: finalGrades }).eq("id", uid);
      if (error) throw error;
      return json({ success: true, user_id: uid, grades: finalGrades });
    }

    // --- Bannissement des comptes boutique ---
    async function resolveUser(): Promise<{ id: string; username: string; grade: string | null } | null> {
      const uid = sanitize(body?.user_id, 60);
      const uname = sanitize(body?.username, 120);
      if (!uid && !uname) return null;
      let q = supabase.from("app_users").select("id, username, grade");
      q = uid ? q.eq("id", uid) : q.ilike("username", uname);
      const { data } = await q.maybeSingle();
      return (data as any) || null;
    }

    if (action === "ban_user") {
      const target = await resolveUser();
      if (!target) return json({ error: "Utilisateur introuvable (fournir user_id ou username)" }, 404);
      if (target.grade === "Admin") return json({ error: "Impossible de bannir un administrateur" }, 400);

      const reason = sanitize(body?.reason, 500);
      const hours = Number(body?.duration_hours);
      let until: string | null = null;
      if (Number.isFinite(hours) && hours > 0) {
        until = new Date(Date.now() + hours * 3600_000).toISOString();
      } else if (typeof body?.ban_until === "string" && !Number.isNaN(Date.parse(body.ban_until))) {
        until = new Date(body.ban_until).toISOString();
      }

      const { error } = await supabase
        .from("app_users")
        .update({
          is_banned: true,
          banned_at: new Date().toISOString(),
          ban_until: until,
          ban_reason: reason || null,
        })
        .eq("id", target.id);
      if (error) throw error;
      await supabase.from("session_tokens").delete().eq("user_id", target.id);

      return json({
        success: true,
        user_id: target.id,
        username: target.username,
        ban_reason: reason || null,
        ban_until: until,
        permanent: until === null,
      });
    }

    if (action === "unban_user") {
      const target = await resolveUser();
      if (!target) return json({ error: "Utilisateur introuvable (fournir user_id ou username)" }, 404);
      const { error } = await supabase
        .from("app_users")
        .update({ is_banned: false, banned_at: null, ban_until: null, ban_reason: null })
        .eq("id", target.id);
      if (error) throw error;
      return json({ success: true, user_id: target.id, username: target.username, is_banned: false });
    }

    if (action === "list_banned_users") {
      const limit = Math.min(Math.max(Number(body?.limit) || 50, 1), 200);
      const { data, error } = await supabase
        .from("app_users")
        .select("id, username, ban_reason, ban_until, banned_at")
        .eq("is_banned", true)
        .order("banned_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      const users = (data || []).map((u: any) => ({ ...u, permanent: u.ban_until === null }));
      return json({ success: true, count: users.length, users });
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

      // Résout un compte administrateur de la boutique pour la session éphémère
      let adminId: string | null = null;
      {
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
