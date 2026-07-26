// Supplier-side management of Reseller API keys.
// Actions: list | create | update | delete
// Raw keys are shown ONCE at creation, then only the SHA-256 hash is stored.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";
import { decryptAES } from "../_shared/aes.ts";
import { deliverTrackingToTicket } from "../_shared/reseller-ticket.ts";
import { forwardOrderToSource } from "../_shared/reseller-forward.ts";
import { cleanRef, cleanText, resellerFetch, safeFetch } from "../_shared/reseller-guard.ts";
import { SITE_BASE_URL } from "../_shared/site-url.ts";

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

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashSessionToken(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  if (!user || user.grade !== "Admin") return null;
  return user;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function generateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `rsk_live_${out}`;
}

const clampPercent = (v: unknown) => Math.max(0, Math.min(95, Number(v) || 0));

const sanitizeUuidArray = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200)
    : [];

const sanitizeIps = (v: unknown): string[] =>
  Array.isArray(v)
    ? v
        .filter((x) => typeof x === "string" && /^[0-9a-fA-F.:]{3,45}$/.test(x.trim()))
        .map((x) => x.trim())
        .slice(0, 50)
    : [];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = await req.json().catch(() => ({}));
    const { action, session_token } = body;

    const admin = await validateAdmin(supabase, session_token || null);
    if (!admin) return json({ error: "Accès refusé" }, 403);

    if (action === "list") {
      const [keysRes, catsRes] = await Promise.all([
        supabase
          .from("reseller_api_keys")
          .select(
            "id, label, key_prefix, is_active, discount_percent, allowed_category_ids, allowed_ips, last_used_at, notes, created_at",
          )
          .order("created_at", { ascending: false }),
        supabase.from("categories").select("id, name, sort_order").order("sort_order"),
      ]);
      const categories = await Promise.all(
        (catsRes.data || []).map(async (c: any) => ({ id: c.id, name: await decryptAES(c.name) })),
      );
      return json({
        success: true,
        keys: keysRes.data || [],
        categories,
        api_base: SITE_BASE_URL,
      });
    }

    if (action === "create") {
      const label = String(body.label || "").trim().slice(0, 80);
      if (!label) return json({ error: "Nom de la clé requis" }, 400);
      const raw = generateKey();
      const { data, error } = await supabase
        .from("reseller_api_keys")
        .insert({
          label,
          key_hash: await sha256Hex(raw),
          key_prefix: raw.slice(0, 17),
          discount_percent: clampPercent(body.discount_percent),
          allowed_category_ids: sanitizeUuidArray(body.allowed_category_ids),
          allowed_ips: sanitizeIps(body.allowed_ips),
          notes: typeof body.notes === "string" ? body.notes.slice(0, 500) : null,
          created_by: admin.id as string,
        })
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);
      return json({ success: true, id: data.id, api_key: raw });
    }

    if (action === "update") {
      const id = String(body.id || "");
      if (!id) return json({ error: "id requis" }, 400);
      const updates: Record<string, unknown> = {};
      if (typeof body.label === "string") updates.label = body.label.trim().slice(0, 80);
      if (body.discount_percent !== undefined) updates.discount_percent = clampPercent(body.discount_percent);
      if (body.allowed_category_ids !== undefined)
        updates.allowed_category_ids = sanitizeUuidArray(body.allowed_category_ids);
      if (body.allowed_ips !== undefined) updates.allowed_ips = sanitizeIps(body.allowed_ips);
      if (body.is_active !== undefined) updates.is_active = !!body.is_active;
      if (body.notes !== undefined)
        updates.notes = typeof body.notes === "string" ? body.notes.slice(0, 500) : null;
      const { error } = await supabase.from("reseller_api_keys").update(updates).eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    if (action === "delete") {
      const id = String(body.id || "");
      if (!id) return json({ error: "id requis" }, 400);
      const { error } = await supabase.from("reseller_api_keys").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ success: true });
    }

    // ---- Reseller activity dashboards -------------------------------------

    // ARCHIVAGE des lignes Ventes / Achats (même logique que les commandes)
    const loadArchivedRefs = async (scope: "sale" | "purchase") => {
      const { data } = await supabase
        .from("reseller_archives")
        .select("ref")
        .eq("scope", scope)
        .limit(5000);
      return new Set<string>((data || []).map((r: any) => String(r.ref)));
    };

    if (action === "archive_item" || action === "unarchive_item") {
      const scope = body.scope === "purchase" ? "purchase" : body.scope === "sale" ? "sale" : null;
      const ref = typeof body.ref === "string" ? body.ref.trim().slice(0, 200) : "";
      if (!scope || !ref) return json({ error: "scope/ref requis" }, 400);
      if (action === "archive_item") {
        const { error } = await supabase
          .from("reseller_archives")
          .upsert({ scope, ref }, { onConflict: "scope,ref" });
        if (error) return json({ error: error.message }, 500);
      } else {
        const { error } = await supabase
          .from("reseller_archives")
          .delete()
          .eq("scope", scope)
          .eq("ref", ref);
        if (error) return json({ error: error.message }, 500);
      }
      return json({ success: true });
    }

    // VENTES : ce que mes revendeurs m'ont acheté via mes clés API
    if (action === "list_sales") {
      const archivedOnly = !!body.archived;
      const archivedRefs = await loadArchivedRefs("sale");
      const { data, error } = await supabase
        .from("reseller_sales")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) return json({ error: error.message }, 500);
      const all = data || [];
      const sales = all.filter((r: any) => archivedRefs.has(String(r.id)) === archivedOnly);
      // Totaux calculés sur TOUTES les ventes (archivées incluses) pour des stats fiables
      const total = all.reduce((s: number, r: any) => s + (Number(r.amount_eur) || 0), 0);
      return json({
        success: true,
        sales,
        total_eur: Math.round(total * 100) / 100,
        archived_count: all.filter((r: any) => archivedRefs.has(String(r.id))).length,
        total_count: all.length,
      });
    }


    // ACHATS : ventes sur ma boutique de produits importés d'un revendeur
    if (action === "list_purchases") {
      // 1) produits encore présents liés à un revendeur (via source_id ou métadonnées d'import)
      const { data: prods } = await supabase
        .from("products")
        .select("id, reseller_source_id, reseller_meta");
      const { data: sources } = await supabase
        .from("reseller_sources")
        .select("id, label, default_markup_percent");
      const sourceById = new Map<string, any>((sources || []).map((s: any) => [s.id, s]));
      const sourceByLabel = new Map<string, any>(
        (sources || []).map((s: any) => [String(s.label || "").toLowerCase(), s]),
      );

      const prodInfo = new Map<string, any>();
      for (const p of prods || []) {
        const meta = (p.reseller_meta || {}) as any;
        const src =
          (p.reseller_source_id && sourceById.get(p.reseller_source_id)) ||
          (meta.supplier_label && sourceByLabel.get(String(meta.supplier_label).toLowerCase())) ||
          null;
        if (!src && !meta.supplier_label && !meta.reseller_price) continue;
        prodInfo.set(p.id, {
          source_id: src?.id || null,
          source_label: src?.label || meta.supplier_label || "Fournisseur",
          markup:
            Number(meta.markup_percent) || Number(src?.default_markup_percent) || 0,
          reseller_price: meta.reseller_price != null ? Number(meta.reseller_price) : null,
          supplier_name: meta.supplier_name || null,
        });
      }

      // 2) lignes de commande : snapshot revendeur (persistant même si le produit
      //    a été supprimé) + repli sur les produits encore présents.
      const itemCols =
        "id, order_id, product_id, product_name, variant_label, price, quantity, reseller_source_id, reseller_source_label, reseller_unit_cost_eur, reseller_markup_percent, reseller_supplier_name";
      const [snapRes, prodRes] = await Promise.all([
        supabase
          .from("order_items")
          .select(itemCols)
          .not("reseller_source_label", "is", null)
          .limit(2000),
        prodInfo.size > 0
          ? supabase.from("order_items").select(itemCols).in("product_id", [...prodInfo.keys()]).limit(2000)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      const itemsById = new Map<string, any>();
      for (const it of [...((snapRes as any).data || []), ...((prodRes as any).data || [])]) {
        itemsById.set(it.id, it);
      }
      const items = [...itemsById.values()];

      // 3) commandes + acheteurs (on inclut aussi les commandes connues via
      //    les paiements/transmissions revendeur, pour ne rien perdre)
      const { data: allPayouts } = await supabase
        .from("reseller_payouts")
        .select("order_id, source_id, source_label, amount_eur, status, currency, txid, created_at, items")
        .order("created_at", { ascending: false })
        .limit(1000);
      const { data: allForwards } = await supabase
        .from("reseller_order_forwards")
        .select(
          "order_id, source_id, source_label, status, sent_at, error, shipping_included, tracking_number, tracking_message, tracking_received_at, ticket_sent_at",
        )
        .limit(1000);

      const orderIds = [
        ...new Set([
          ...items.map((i: any) => i.order_id),
          ...(allPayouts || []).map((p: any) => p.order_id),
          ...(allForwards || []).map((f: any) => f.order_id),
        ].filter(Boolean)),
      ];
      if (orderIds.length === 0) {
        return json({ success: true, purchases: [], total_cost_eur: 0, total_sale_eur: 0 });
      }

      const ordersMap = new Map<string, any>();
      {
        const { data: orders } = await supabase
          .from("orders")
          .select("id, total, status, created_at, payment_method, user_id")
          .in("id", orderIds);
        const userIds = [...new Set((orders || []).map((o: any) => o.user_id).filter(Boolean))];
        const usersMap = new Map<string, string>();
        if (userIds.length) {
          const { data: users } = await supabase
            .from("app_users")
            .select("id, username")
            .in("id", userIds);
          for (const u of users || []) usersMap.set(u.id, u.username);
        }
        for (const o of orders || []) {
          ordersMap.set(o.id, { ...o, username: usersMap.get(o.user_id) || null });
        }
      }

      // 3bis) statut du ticket support lié à chaque commande (pour bloquer les
      //       actions de suivi quand le ticket est clos / la commande livrée)
      const ticketStatusMap = new Map<string, string>();
      {
        const { data: tickets } = await supabase
          .from("support_tickets")
          .select("order_id, status, created_at")
          .in("order_id", orderIds)
          .order("created_at", { ascending: false });
        for (const t of tickets || []) {
          if (t.order_id && !ticketStatusMap.has(t.order_id)) ticketStatusMap.set(t.order_id, t.status);
        }
      }

      // 4) paiements / transmissions indexés
      const payoutKey = (o: string, s: string | null) => `${o}::${s || ""}`;
      const labelKey = (o: string, l: string | null) => `${o}::label:${String(l || "").toLowerCase()}`;
      const payoutMap = new Map<string, any>();
      for (const p of allPayouts || []) {
        payoutMap.set(p.source_id ? payoutKey(p.order_id, p.source_id) : labelKey(p.order_id, p.source_label), p);
      }
      const forwardMap = new Map<string, any>();
      for (const f of allForwards || []) {
        forwardMap.set(f.source_id ? payoutKey(f.order_id, f.source_id) : labelKey(f.order_id, f.source_label), f);
      }

      // 5) regroupement par commande + fournisseur
      const groups = new Map<string, any>();
      const makeGroup = (key: string, orderId: string, sourceId: string | null, sourceLabel: string) => {
        let g = groups.get(key);
        if (g) return g;
        const order = ordersMap.get(orderId) || null;
        const payout = payoutMap.get(key) || null;
        const fwd = forwardMap.get(key) || null;
        g = {
          id: key,
          order_id: orderId,
          source_id: sourceId,
          source_label: payout?.source_label || fwd?.source_label || sourceLabel,
          amount_eur: 0,
          sale_eur: 0,
          status: payout?.status || "non payé",
          currency: payout?.currency || null,
          txid: payout?.txid || null,
          created_at: order?.created_at || payout?.created_at || fwd?.sent_at || null,
          forward_status: fwd?.status || null,
          forwarded_at: fwd?.sent_at || null,
          forward_error: fwd?.error || null,
          tracking_number: fwd?.tracking_number || null,
          tracking_message: fwd?.tracking_message || null,
          tracking_received_at: fwd?.tracking_received_at || null,
          ticket_sent_at: fwd?.ticket_sent_at || null,
          ticket_status: ticketStatusMap.get(orderId) || null,
          order,
          items: [],
        };
        groups.set(key, g);
        return g;
      };

      for (const it of items) {
        const fallback = prodInfo.get(it.product_id);
        const sourceId = it.reseller_source_id || fallback?.source_id || null;
        const sourceLabel = it.reseller_source_label || fallback?.source_label || "Fournisseur";
        const markup =
          it.reseller_markup_percent != null
            ? Number(it.reseller_markup_percent)
            : Number(fallback?.markup) || 0;
        const resellerPrice =
          it.reseller_unit_cost_eur != null
            ? Number(it.reseller_unit_cost_eur)
            : fallback?.reseller_price ?? null;

        const key = sourceId ? payoutKey(it.order_id, sourceId) : labelKey(it.order_id, sourceLabel);
        const line = Number(it.price) * Number(it.quantity || 1);
        const unitCost =
          resellerPrice != null && resellerPrice > 0
            ? resellerPrice
            : Number(it.price) / (1 + markup / 100);
        const cost = unitCost * Number(it.quantity || 1);

        const g = makeGroup(key, it.order_id, sourceId, sourceLabel);
        g.amount_eur += cost;
        g.sale_eur += line;
        g.items.push({
          product_name: it.reseller_supplier_name || fallback?.supplier_name || it.product_name,
          variant_label: it.variant_label,
          quantity: it.quantity,
          price: it.price,
        });
      }

      // 5b) achats historiques sans lignes de commande retrouvables :
      //     on les reconstruit depuis le paiement / la transmission archivés.
      for (const p of allPayouts || []) {
        const key = p.source_id ? payoutKey(p.order_id, p.source_id) : labelKey(p.order_id, p.source_label);
        if (groups.has(key)) continue;
        const g = makeGroup(key, p.order_id, p.source_id || null, p.source_label || "Fournisseur");
        g.amount_eur = Number(p.amount_eur) || 0;
        const arr = Array.isArray(p.items) ? p.items : [];
        for (const li of arr) {
          const qty = Number(li.quantity || 1);
          const price = Number(li.sale_price ?? li.unit_cost_eur ?? 0);
          g.sale_eur += price * qty;
          g.items.push({
            product_name: li.product_name || "Produit supprimé",
            variant_label: li.variant_label || null,
            quantity: qty,
            price,
          });
        }
      }
      for (const f of allForwards || []) {
        const key = f.source_id ? payoutKey(f.order_id, f.source_id) : labelKey(f.order_id, f.source_label);
        if (groups.has(key)) continue;
        makeGroup(key, f.order_id, f.source_id || null, f.source_label || "Fournisseur");
      }


      const archivedOnlyP = !!body.archived;
      const archivedRefsP = await loadArchivedRefs("purchase");
      const allGroups = [...groups.values()].map((g) => ({
        ...g,
        amount_eur: Math.round(g.amount_eur * 100) / 100,
        sale_eur: Math.round(g.sale_eur * 100) / 100,
      }));
      const purchases = allGroups
        .filter((g) => archivedRefsP.has(String(g.id)) === archivedOnlyP)
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
        .slice(0, 300);

      // Totaux calculés sur TOUS les achats (archivés inclus) pour des stats fiables
      const totalCost = allGroups.reduce((s: number, r: any) => s + (Number(r.amount_eur) || 0), 0);
      const totalSale = allGroups.reduce((s: number, r: any) => s + (Number(r.sale_eur) || 0), 0);
      return json({
        success: true,
        purchases,
        total_cost_eur: Math.round(totalCost * 100) / 100,
        total_sale_eur: Math.round(totalSale * 100) / 100,
        archived_count: allGroups.filter((g) => archivedRefsP.has(String(g.id))).length,
        total_count: allGroups.length,
      });

    }

    // ENVOI DE LA COMMANDE AU REVENDEUR (fournisseur)
    // Transmet uniquement : produits concernés + champs de livraison saisis par
    // l'acheteur. Aucune info de compte / paiement / autre produit n'est envoyée.
    if (action === "forward_order") {
      const orderId = String(body.order_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "Commande invalide" }, 400);
      const sourceId = typeof body.source_id === "string" && /^[0-9a-f-]{36}$/i.test(body.source_id)
        ? body.source_id
        : null;
      if (!sourceId) return json({ error: "Fournisseur inconnu pour cette commande" }, 400);

      const result = await forwardOrderToSource(supabase, {
        orderId,
        sourceId,
        sentBy: admin.id as string,
      });
      if (!result.ok) {
        const code = result.status === "already_sent" ? 409 : result.status === "failed" ? 502 : 400;
        return json({ error: result.error || "Envoi impossible" }, code);
      }
      return json({
        success: true,
        items_sent: result.items_sent,
        shipping_fields_sent: result.shipping_fields_sent,
      });
    }

    // CÔTÉ VENTES (fournisseur) : ajouter/mettre à jour le suivi de colis et un
    // message de détails, puis le publier pour la boutique revendeuse.
    if (action === "set_sale_tracking") {
      const saleId = String(body.sale_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(saleId)) return json({ error: "Vente invalide" }, 400);
      const tracking = cleanRef(body.tracking_number, 120) || "";
      const message = cleanText(body.tracking_message, 2000) || "";

      if (!tracking && !message) {
        return json({ error: "Renseignez un suivi ou un message" }, 400);
      }
      // Verrouillage : plus aucune modification si la commande est livrée /
      // annulée côté revendeur et que le paiement a bien été encaissé.
      const { data: current } = await supabase
        .from("reseller_sales")
        .select("fulfillment_status, status")
        .eq("id", saleId)
        .maybeSingle();
      const ful = String(current?.fulfillment_status || "").toLowerCase();
      const closed = ["livrée", "livree", "annulée", "annulee"].includes(ful);
      if (closed && String(current?.status || "").toLowerCase() === "received") {
        return json({ error: "Commande livrée et payée : le suivi n'est plus modifiable" }, 400);
      }
      const now = new Date().toISOString();
      const fulfillment = tracking ? "expédiée" : "en cours";

      const { data: sale, error } = await supabase
        .from("reseller_sales")
        .update({
          tracking_number: tracking || null,
          tracking_message: message || null,
          tracking_sent_at: now,
          fulfillment_status: fulfillment,
          updated_at: now,
        })
        .eq("id", saleId)
        .select("id, remote_order_ref, callback_url, callback_secret")
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);

      // PUSH AUTOMATIQUE vers la boutique revendeuse (création ET modification).
      let pushed = false;
      let pushError: string | null = null;
      if (sale?.callback_url && sale?.callback_secret) {
        try {
          // safeFetch : HTTPS public uniquement, pas de redirection, timeout.
          // Empêche qu'une boutique revendeuse fasse pointer le rappel vers un
          // service interne (SSRF).
          const res = await safeFetch(String(sale.callback_url), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              order_ref: sale.remote_order_ref,
              secret: sale.callback_secret,
              tracking_number: tracking || null,
              tracking_message: message || null,
              fulfillment_status: fulfillment,
            }),
          });

          const txt = await res.text();
          if (!res.ok) {
            let parsed: any = {};
            try { parsed = JSON.parse(txt); } catch { /* ignore */ }
            throw new Error(parsed?.error || `HTTP ${res.status}`);
          }
          pushed = true;
        } catch (e: any) {
          pushError = String(e?.message || "Envoi automatique impossible").slice(0, 300);
        }
        await supabase
          .from("reseller_sales")
          .update({ tracking_pushed_at: pushed ? now : null, tracking_push_error: pushError })
          .eq("id", saleId);
      }

      return json({ success: true, tracking_sent_at: now, pushed, push_error: pushError });
    }


    // CÔTÉ ACHATS : récupérer le suivi publié par le fournisseur pour ma commande.
    if (action === "sync_forward_tracking") {
      const orderId = String(body.order_id || "");
      const sourceId = String(body.source_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^[0-9a-f-]{36}$/i.test(sourceId)) {
        return json({ error: "Paramètres invalides" }, 400);
      }
      const { data: source } = await supabase
        .from("reseller_sources")
        .select("id, label, base_url, api_key_encrypted, is_active")
        .eq("id", sourceId)
        .maybeSingle();
      if (!source) return json({ error: "Fournisseur introuvable" }, 404);
      if (source.is_active === false) return json({ error: "Fournisseur désactivé" }, 403);

      // Garde-fou : seule une commande réellement transmise à CE fournisseur
      // peut être synchronisée (pas d'accès croisé entre boutiques).
      const { data: fwdRow } = await supabase
        .from("reseller_order_forwards")
        .select("id, status")
        .eq("order_id", orderId)
        .eq("source_id", sourceId)
        .maybeSingle();
      if (!fwdRow) return json({ error: "Commande non transmise à ce fournisseur" }, 403);

      let payload: any = null;
      try {
        const apiKey = await decryptAES(source.api_key_encrypted);
        const res = await resellerFetch(String(source.base_url), {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-reseller-key": apiKey },
          body: JSON.stringify({ action: "order_status", remote_order_ref: orderId }),
        });
        const text = await res.text();
        try { payload = JSON.parse(text); } catch { payload = null; }
        if (!res.ok) return json({ error: payload?.error || `HTTP ${res.status}` }, 502);
      } catch (e: any) {
        return json({ error: String(e?.message || "Synchronisation impossible").slice(0, 300) }, 502);
      }

      // Le contenu vient d'une autre boutique : nettoyage strict avant stockage.
      const tracking = cleanRef(payload?.tracking_number, 120);
      const message = cleanText(payload?.tracking_message, 2000);

      await supabase
        .from("reseller_order_forwards")
        .update({
          tracking_number: tracking,
          tracking_message: message,
          tracking_received_at: tracking || message ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("order_id", orderId)
        .eq("source_id", sourceId);

      // Transmission automatique au client (uniquement si le suivi a changé).
      const auto = await deliverTrackingToTicket(supabase, {
        orderId,
        sourceId,
        senderId: admin.id as string,
      });

      return json({
        success: true,
        tracking_number: tracking,
        tracking_message: message,
        fulfillment_status: payload?.fulfillment_status ?? null,
        ticket_sent: auto.sent,
      });
    }


    // CÔTÉ ACHATS : transmettre le suivi reçu à l'acheteur dans son ticket support.
    if (action === "send_tracking_to_ticket") {
      const orderId = String(body.order_id || "");
      const sourceId = String(body.source_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^[0-9a-f-]{36}$/i.test(sourceId)) {
        return json({ error: "Paramètres invalides" }, 400);
      }
      const res = await deliverTrackingToTicket(supabase, {
        orderId,
        sourceId,
        senderId: admin.id as string,
        force: true,
      });
      if (!res.sent) return json({ error: res.reason || "Envoi impossible" }, 400);
      return json({ success: true, ticket_id: res.ticket_id, sent_at: res.sent_at });
    }



    // TRANSACTIONS : tous les mouvements crypto reçus + envoyés
    if (action === "list_transactions") {
      const [salesRes, payoutsRes] = await Promise.all([
        supabase
          .from("reseller_sales")
          .select("id, api_key_label, buyer_shop, amount_eur, currency, crypto_amount, destination_address, txid, status, remote_order_ref, created_at")
          .order("created_at", { ascending: false })
          .limit(300),
        supabase
          .from("reseller_payouts")
          .select("id, source_id, source_label, order_id, amount_eur, currency, crypto_amount, destination_address, txid, status, fee_eur, error, attempts, items, created_at, sent_at")
          .order("created_at", { ascending: false })
          .limit(300),
      ]);

      const incoming = (salesRes.data || []).map((r: any) => ({
        id: r.id,
        direction: "in" as const,
        counterparty: r.buyer_shop || r.api_key_label || "Revendeur",
        amount_eur: Number(r.amount_eur) || 0,
        currency: r.currency,
        crypto_amount: r.crypto_amount,
        address: r.destination_address,
        txid: r.txid,
        status: r.status,
        fee_eur: null,
        order_ref: r.remote_order_ref,
        at: r.created_at,
      }));
      const outgoing = (payoutsRes.data || []).map((r: any) => ({
        id: r.id,
        direction: "out" as const,
        counterparty: r.source_label || "Fournisseur",
        amount_eur: Number(r.amount_eur) || 0,
        currency: r.currency,
        crypto_amount: r.crypto_amount,
        address: r.destination_address,
        txid: r.txid,
        status: r.status,
        fee_eur: r.fee_eur,
        error: r.error,
        attempts: r.attempts,
        items: r.items || [],
        // Permet de relancer le paiement depuis la page Transactions
        order_id: r.order_id,
        source_id: r.source_id,
        order_ref: r.order_id,
        created_at: r.created_at,
        sent_at: r.sent_at,
        at: r.sent_at || r.created_at,
      }));

      const transactions = [...incoming, ...outgoing].sort(
        (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
      );
      const r2 = (n: number) => Math.round(n * 100) / 100;
      return json({
        success: true,
        transactions,
        total_in_eur: r2(
          incoming.filter((r) => r.status === "received" || r.status === "sent").reduce((s, r) => s + r.amount_eur, 0),
        ),
        total_out_eur: r2(outgoing.filter((r) => r.status === "sent").reduce((s, r) => s + r.amount_eur, 0)),
      });
    }

    return json({ error: "Action inconnue" }, 400);

  } catch (e: any) {
    console.error("[admin-reseller]", e);
    return json({ error: e?.message || "Erreur interne" }, 500);
  }
});
