/**
 * Loteries (concours avec tickets en points).
 *
 * Toutes les actions passent par le client service-role et valident la session
 * comme les Cadeaux. Les lots gagnés sont matérialisés dans `gift_redemptions`
 * (avec `lottery_prize_id`) afin de réutiliser tel quel le parcours de
 * récupération : ajout gratuit au panier ou ouverture d'un ticket support.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { decryptAES } from "@/lib/crypto/aes.server";
import { notifyAdmin } from "@/lib/server/notify-admin.server";

type Body = Record<string, any>;

const db = () => supabaseAdmin as any;

function fail(message: string): never {
  throw new Error(message);
}

async function safeDecrypt(v: string | null | undefined): Promise<string | null> {
  if (!v) return v ?? null;
  try {
    return await decryptAES(v);
  } catch {
    return v;
  }
}

async function resolveUser(token: string | null) {
  if (!token) return null;
  const [h1, h2] = [await hashSessionToken(token), await legacySessionTokenHash(token)];
  const { data: session } = await db()
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [h1, h2])
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await db()
    .from("app_users")
    .select("id, username, grade, points_balance")
    .eq("id", session.user_id)
    .maybeSingle();
  return (user as any) || null;
}

/** Produits + variantes des lots, décryptés. */
async function hydratePrizes(prizes: any[]) {
  const productIds = [...new Set(prizes.map((p) => p.product_id))];
  const variantIds = [...new Set(prizes.map((p) => p.variant_id).filter(Boolean))] as string[];
  const [prodsRes, varsRes] = await Promise.all([
    productIds.length
      ? db().from("products").select("id, name, price, image_url, image_urls, image_group_ids").in("id", productIds)
      : Promise.resolve({ data: [] }),
    variantIds.length
      ? db().from("product_variants").select("id, label, price, promo_price, group_id").in("id", variantIds)
      : Promise.resolve({ data: [] }),
  ]);
  const prodMap = new Map(((prodsRes as any).data || []).map((p: any) => [p.id, p]));
  const varMap = new Map(((varsRes as any).data || []).map((v: any) => [v.id, v]));

  // Nom du groupe de déclinaison de chaque variante retenue : le panel affiche
  // « Déclinaison — Variante ». Une variante sans groupe garde group_name null.
  const groupIds = [
    ...new Set(
      ((varsRes as any).data || [])
        .map((v: any) => v.group_id)
        .filter(Boolean),
    ),
  ] as string[];
  const { data: groupRows } = groupIds.length
    ? await db().from("product_variant_groups").select("id, name, sort_order").in("id", groupIds)
    : { data: [] as any[] };
  const groupMap = new Map(((groupRows || []) as any[]).map((g: any) => [g.id, g]));

  /** Image du lot : celle liée au groupe de la déclinaison si elle existe, sinon la principale. */
  const prizeImage = (p: any, v: any): string | null => {
    const urls: string[] = Array.isArray(p?.image_urls) ? p.image_urls : [];
    const groups: string[] = Array.isArray(p?.image_group_ids) ? p.image_group_ids : [];
    if (v?.group_id) {
      const idx = groups.findIndex((g) => g && g === v.group_id);
      if (idx >= 0 && urls[idx]) return urls[idx];
    }
    return p?.image_url || urls[0] || null;
  };

  return Promise.all(
    prizes.map(async (pr) => {
      const p: any = prodMap.get(pr.product_id) || null;
      const v: any = pr.variant_id ? varMap.get(pr.variant_id) || null : null;
      return {
        id: pr.id,
        giveaway_id: pr.giveaway_id,
        product_id: pr.product_id,
        variant_id: pr.variant_id ?? null,
        sort_order: Number(pr.sort_order) || 0,
        product: p
          ? {
              id: p.id,
              name: await safeDecrypt(p.name),
              price: Number(p.price),
              image_url: prizeImage(p, v),
            }
          : null,
        variant: v
          ? {
              id: v.id,
              label: v.label,
              price: Number(v.price),
              promo_price: v.promo_price != null ? Number(v.promo_price) : null,
              group_id: v.group_id ?? null,
              group_name: (v.group_id ? (groupMap.get(v.group_id) as any)?.name : null) ?? null,
            }
          : null,
      };
    }),
  );

}

async function usernamesFor(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data } = await db().from("app_users").select("id, username").in("id", ids);
  return new Map(((data || []) as any[]).map((u: any) => [u.id, u.username as string]));
}

/** Concours + lots + participation, pour l'affichage public et admin. */
async function loadGiveaways(opts: { onlyActive: boolean; userId?: string | null }) {
  const q = db().from("lottery_giveaways").select("*").order("ends_at", { ascending: true });
  const { data: rows } = opts.onlyActive ? await q.eq("is_active", true) : await q;
  const list = (rows || []) as any[];
  if (!list.length) return [];
  const ids = list.map((g) => g.id);

  const [prizesRes, ticketsRes, winnersRes] = await Promise.all([
    db().from("lottery_prizes").select("*").in("giveaway_id", ids).order("sort_order"),
    db().from("lottery_tickets").select("giveaway_id, user_id, tickets, points_spent").in("giveaway_id", ids),
    db().from("lottery_winners").select("id, giveaway_id, prize_id, user_id, tickets_held, redemption_id").in("giveaway_id", ids),
  ]);

  const prizes = await hydratePrizes(((prizesRes as any).data || []) as any[]);
  const tickets = ((ticketsRes as any).data || []) as any[];
  const winners = ((winnersRes as any).data || []) as any[];

  const userIds = [...new Set([...tickets.map((t) => t.user_id), ...winners.map((w) => w.user_id)])];
  const names = await usernamesFor(userIds);

  return list.map((g) => {
    const gPrizes = prizes.filter((p) => p.giveaway_id === g.id);
    const gTickets = tickets.filter((t) => t.giveaway_id === g.id);
    const byUser = new Map<string, number>();
    for (const t of gTickets) byUser.set(t.user_id, (byUser.get(t.user_id) || 0) + (Number(t.tickets) || 0));
    const leaderboard = [...byUser.entries()]
      .map(([user_id, count]) => ({ user_id, username: names.get(user_id) || "—", tickets: count }))
      .sort((a, b) => b.tickets - a.tickets)
      .slice(0, 50);
    const gWinners = winners
      .filter((w) => w.giveaway_id === g.id)
      .map((w) => ({
        id: w.id,
        prize_id: w.prize_id,
        user_id: w.user_id,
        username: names.get(w.user_id) || "—",
        tickets_held: Number(w.tickets_held) || 0,
        redemption_id: w.redemption_id || null,
        prize: gPrizes.find((p) => p.id === w.prize_id) || null,
      }));

    return {
      id: g.id,
      title: g.title,
      description: g.description,
      image_url: g.image_url,
      starts_at: g.starts_at,
      ends_at: g.ends_at,
      ticket_cost_points: Number(g.ticket_cost_points) || 1,
      is_active: g.is_active !== false,
      status: g.status as string,
      drawn_at: g.drawn_at,
      prizes: gPrizes,
      total_tickets: gTickets.reduce((s, t) => s + (Number(t.tickets) || 0), 0),
      participants: byUser.size,
      leaderboard,
      winners: gWinners,
      my_tickets: opts.userId ? byUser.get(opts.userId) || 0 : 0,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Tirage au sort                                                              */
/* -------------------------------------------------------------------------- */

function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 0) return 0;
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return Number(buf[0] % maxExclusive);
}

/**
 * Tire au sort les gagnants d'un concours : un gagnant par lot, tirage pondéré
 * par le nombre de tickets (un même participant peut gagner plusieurs lots).
 * Idempotent : le verrou base garantit un seul tirage par concours.
 */
export async function drawGiveaway(giveawayId: string): Promise<{ drawn: boolean; winners: number }> {
  const { data: locked } = await db().rpc("lottery_lock_draw", { p_giveaway: giveawayId });
  if (!locked) return { drawn: false, winners: 0 };

  try {
    const [{ data: prizesRaw }, { data: ticketRows }, { data: giveaway }] = await Promise.all([
      db().from("lottery_prizes").select("*").eq("giveaway_id", giveawayId).order("sort_order"),
      db().from("lottery_tickets").select("user_id, tickets").eq("giveaway_id", giveawayId),
      db().from("lottery_giveaways").select("title").eq("id", giveawayId).maybeSingle(),
    ]);

    const pool: string[] = [];
    const totals = new Map<string, number>();
    for (const t of ((ticketRows || []) as any[])) {
      const n = Number(t.tickets) || 0;
      totals.set(t.user_id, (totals.get(t.user_id) || 0) + n);
      for (let i = 0; i < n; i += 1) pool.push(t.user_id);
    }

    const prizes = await hydratePrizes(((prizesRaw || []) as any[]));
    let created = 0;
    const seed = crypto.randomUUID();

    if (pool.length > 0) {
      for (const prize of prizes) {
        const winnerId = pool[randomInt(pool.length)];
        if (!winnerId) continue;

        const { data: prodRow } = await db().from("products").select("name").eq("id", prize.product_id).maybeSingle();
        const productName = await safeDecrypt(prodRow?.name ?? null);
        const variantLabel = prize.variant?.label ?? null;

        const { data: redemption } = await db()
          .from("gift_redemptions")
          .insert({
            user_id: winnerId,
            gift_item_id: null,
            lottery_prize_id: prize.id,
            product_id: prize.product_id,
            variant_id: prize.variant_id,
            product_name: productName,
            variant_label: variantLabel,
            points_spent: 0,
            status: "pending",
          })
          .select("id")
          .maybeSingle();

        const { error } = await db().from("lottery_winners").insert({
          giveaway_id: giveawayId,
          prize_id: prize.id,
          user_id: winnerId,
          tickets_held: totals.get(winnerId) || 0,
          redemption_id: redemption?.id ?? null,
        });
        if (!error) created += 1;
      }
    }

    await db()
      .from("lottery_giveaways")
      .update({ status: "drawn", drawn_at: new Date().toISOString(), draw_seed: seed })
      .eq("id", giveawayId);

    try {
      await notifyAdmin("lottery_drawn", {
        title: (giveaway as any)?.title || "Loterie",
        winners: created,
        tickets: pool.length,
      });
    } catch {
      /* non bloquant */
    }

    return { drawn: true, winners: created };
  } catch (e) {
    // Le concours reste en 'drawing' : un passage manuel reste possible.
    await db().from("lottery_giveaways").update({ status: "open" }).eq("id", giveawayId).eq("status", "drawing");
    throw e;
  }
}

/** Tâche planifiée : tire au sort tous les concours arrivés à échéance. */
export async function runDueLotteryDraws(): Promise<{ processed: number; results: any[] }> {
  const { data } = await db()
    .from("lottery_giveaways")
    .select("id")
    .eq("status", "open")
    .lte("ends_at", new Date().toISOString())
    .limit(20);
  const results: any[] = [];
  for (const g of ((data || []) as any[])) {
    try {
      const r = await drawGiveaway(g.id);
      results.push({ id: g.id, ...r });
    } catch (e: any) {
      results.push({ id: g.id, error: e?.message || "error" });
    }
  }
  return { processed: results.length, results };
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                     */
/* -------------------------------------------------------------------------- */

export async function handleLotteryAction(body: Body): Promise<any> {
  const action = String(body.action || "");
  const token = (body.session_token as string | null) || null;

  if (action === "public_list") {
    const user = await resolveUser(token);
    const all = await loadGiveaways({ onlyActive: true, userId: user?.id ?? null });
    return { success: true, giveaways: all, points_balance: user?.points_balance ?? null };
  }

  const user = await resolveUser(token);
  if (!user) fail("Non authentifié");

  if (action === "buy_tickets") {
    const giveaway_id = String(body.giveaway_id || "");
    const tickets = Math.floor(Number(body.tickets));
    if (!giveaway_id) fail("giveaway_id requis");
    if (!Number.isFinite(tickets) || tickets < 1) fail("Nombre de tickets invalide");

    const { data, error } = await db().rpc("lottery_buy_tickets", {
      p_user: user.id,
      p_giveaway: giveaway_id,
      p_tickets: tickets,
    });
    if (error) fail(error.message);
    const res = (data || {}) as any;
    if (!res.ok) {
      const messages: Record<string, string> = {
        invalid_tickets: "Nombre de tickets invalide",
        not_found: "Concours introuvable",
        closed: "Ce concours est terminé",
        not_started: "Ce concours n'a pas encore commencé",
        ended: "Ce concours est terminé",
        insufficient_points: "Solde de points insuffisant",
        user_not_found: "Compte introuvable",
      };
      fail(messages[res.error as string] || "Achat impossible");
    }
    return { success: true, tickets: res.tickets, points_spent: res.points_spent, points_balance: res.balance };
  }

  if (action === "my_wins") {
    const { data: wins } = await db()
      .from("lottery_winners")
      .select("id, giveaway_id, prize_id, redemption_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    const list = (wins || []) as any[];
    if (!list.length) return { success: true, wins: [] };

    const redemptionIds = list.map((w) => w.redemption_id).filter(Boolean);
    const [{ data: reds }, { data: prizesRaw }, { data: gvs }] = await Promise.all([
      redemptionIds.length
        ? db()
            .from("gift_redemptions")
            .select("id, product_name, variant_label, status, claimed_at, product_id, variant_id")
            .in("id", redemptionIds)
        : Promise.resolve({ data: [] }),
      db().from("lottery_prizes").select("*").in("id", list.map((w) => w.prize_id)),
      db().from("lottery_giveaways").select("id, title").in("id", list.map((w) => w.giveaway_id)),
    ]);
    const prizes = await hydratePrizes(((prizesRaw || []) as any[]));
    const redMap = new Map(((reds || []) as any[]).map((r: any) => [r.id, r]));
    const gvMap = new Map(((gvs || []) as any[]).map((g: any) => [g.id, g.title]));

    const wins2 = await Promise.all(
      list.map(async (w) => {
        const red: any = w.redemption_id ? redMap.get(w.redemption_id) : null;
        const prize = prizes.find((p) => p.id === w.prize_id) || null;
        return {
          id: w.id,
          giveaway_id: w.giveaway_id,
          giveaway_title: gvMap.get(w.giveaway_id) || "Loterie",
          created_at: w.created_at,
          redemption_id: w.redemption_id,
          status: red?.status || "unknown",
          claimed_at: red?.claimed_at || null,
          product_name: red ? await safeDecrypt(red.product_name) : prize?.product?.name || null,
          variant_label: red?.variant_label || prize?.variant?.label || null,
          prize,
        };
      }),
    );
    return { success: true, wins: wins2 };
  }

  if (action === "claim_to_cart" || action === "claim_via_ticket") {
    const { handleGiftsAction } = await import("@/lib/gifts/gifts.server");
    return handleGiftsAction({ action, session_token: token, redemption_id: body.redemption_id });
  }

  /* ---------------------------- Actions admin ---------------------------- */

  if (user.grade !== "Admin") fail("Accès refusé");
  return handleLotteryAdminAction(body);
}

/**
 * Actions admin des loteries, sans contrôle de session : réservé aux appelants
 * déjà authentifiés (panel local via handleLotteryAction, ou pont PMv2 KEY).
 */
export async function handleLotteryAdminAction(body: Body): Promise<any> {
  const action = String(body.action || "");

  if (action === "admin_list" || action === "list" || action === "bootstrap") {
    return { success: true, giveaways: await loadGiveaways({ onlyActive: false }) };
  }

  if (action === "admin_search_products" || action === "search_products") {
    const { handleGiftsAdminAction } = await import("@/lib/gifts/gifts-admin.server");
    return handleGiftsAdminAction({ action: "search_products", query: body.query });
  }


  if (action === "admin_upsert" || action === "upsert") {
    const id = body.id ? String(body.id) : null;
    const title = String(body.title || "").trim();
    const ends_at = String(body.ends_at || "");
    if (!title) fail("Titre requis");
    if (!ends_at || Number.isNaN(Date.parse(ends_at))) fail("Date de fin invalide");
    const starts_at = body.starts_at && !Number.isNaN(Date.parse(String(body.starts_at)))
      ? new Date(String(body.starts_at)).toISOString()
      : new Date().toISOString();
    const cost = Math.max(1, Math.floor(Number(body.ticket_cost_points ?? 1)) || 1);

    const payload = {
      title,
      description: body.description ? String(body.description) : null,
      image_url: body.image_url ? String(body.image_url) : null,
      starts_at,
      ends_at: new Date(ends_at).toISOString(),
      ticket_cost_points: cost,
      is_active: body.is_active !== false,
    };

    let giveawayId = id;
    if (id) {
      const { error } = await db().from("lottery_giveaways").update(payload).eq("id", id);
      if (error) fail(error.message);
    } else {
      const { data, error } = await db().from("lottery_giveaways").insert(payload).select("id").single();
      if (error) fail(error.message);
      giveawayId = data.id;
    }

    if (Array.isArray(body.prizes)) {
      const { data: gv } = await db().from("lottery_giveaways").select("status").eq("id", giveawayId).maybeSingle();
      if (gv?.status === "drawn") fail("Le tirage a déjà eu lieu : les lots ne peuvent plus changer");
      await db().from("lottery_prizes").delete().eq("giveaway_id", giveawayId);
      const rows = (body.prizes as any[])
        .filter((p) => p && p.product_id)
        .map((p, i) => ({
          giveaway_id: giveawayId,
          product_id: String(p.product_id),
          variant_id: p.variant_id ? String(p.variant_id) : null,
          sort_order: i,
        }));
      if (rows.length) {
        const { error } = await db().from("lottery_prizes").insert(rows);
        if (error) fail(error.message);
      }
    }

    return { success: true, id: giveawayId };
  }

  if (action === "admin_delete" || action === "delete") {
    const id = String(body.id || "");
    if (!id) fail("id requis");
    const { error } = await db().from("lottery_giveaways").delete().eq("id", id);
    if (error) fail(error.message);
    return { success: true };
  }

  if (action === "admin_duplicate" || action === "duplicate") {
    const id = String(body.id || "");
    if (!id) fail("id requis");
    const { data: g } = await db().from("lottery_giveaways").select("*").eq("id", id).maybeSingle();
    if (!g) fail("Concours introuvable");
    const { data: created, error } = await db()
      .from("lottery_giveaways")
      .insert({
        title: `${g.title} (copie)`,
        description: g.description,
        image_url: g.image_url,
        starts_at: new Date().toISOString(),
        ends_at: g.ends_at,
        ticket_cost_points: g.ticket_cost_points,
        is_active: false,
      })
      .select("id")
      .single();
    if (error) fail(error.message);
    const { data: prizes } = await db().from("lottery_prizes").select("*").eq("giveaway_id", id).order("sort_order");
    const rows = ((prizes || []) as any[]).map((p: any, i: number) => ({
      giveaway_id: created.id,
      product_id: p.product_id,
      variant_id: p.variant_id,
      sort_order: i,
    }));
    if (rows.length) await db().from("lottery_prizes").insert(rows);
    return { success: true, id: created.id };
  }

  if (action === "admin_draw" || action === "draw") {
    const id = String(body.id || "");
    if (!id) fail("id requis");
    const res = await drawGiveaway(id);
    if (!res.drawn) fail("Le tirage a déjà été effectué");
    return { success: true, winners: res.winners };
  }

  fail("Action inconnue");
}
