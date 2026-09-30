/**
 * Dons en étoiles Telegram (kit 4.102.0) — bot principal uniquement.
 * /start donation → choix du montant → facture XTR → remerciement.
 * La commission d'affiliation Telegram est reversée nativement par Telegram.
 */
type Cfg = {
  donations_enabled: boolean;
  donation_amounts: number[];
  donation_welcome_text: string | null;
  donation_thanks_text: string | null;
  donation_min: number;
  donation_max: number;
};

const DEFAULT_WELCOME =
  "⭐ <b>Soutenir la boutique</b>\n\nTu peux offrir des étoiles Telegram au bot. Choisis un montant :";
const DEFAULT_THANKS = "💖 Merci pour ton don de <b>{stars} ⭐</b> !";

async function call(tgBase: string, method: string, body: unknown) {
  const r = await fetch(`${tgBase}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return r.json().catch(() => ({}));
}

export async function loadDonationConfig(sb: any): Promise<Cfg> {
  const { data } = await sb
    .from("telegram_config")
    .select("donations_enabled, donation_amounts, donation_welcome_text, donation_thanks_text, donation_min, donation_max")
    .eq("id", 1)
    .maybeSingle();
  const amounts = Array.isArray(data?.donation_amounts)
    ? data.donation_amounts.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 8)
    : [];
  return {
    donations_enabled: data?.donations_enabled ?? true,
    donation_amounts: amounts.length ? amounts : [50, 100, 250, 500],
    donation_welcome_text: data?.donation_welcome_text ?? null,
    donation_thanks_text: data?.donation_thanks_text ?? null,
    donation_min: Math.max(1, Number(data?.donation_min ?? 1)),
    donation_max: Math.min(100000, Math.max(1, Number(data?.donation_max ?? 10000))),
  };
}

export function isDonationStart(text: string): boolean {
  const p = (text.trim().split(/\s+/)[1] || "").toLowerCase();
  return p === "donation" || p === "donnation" || p === "don";
}

export async function sendDonationMenu(sb: any, tgBase: string, chatId: number) {
  const cfg = await loadDonationConfig(sb);
  if (!cfg.donations_enabled) {
    await call(tgBase, "sendMessage", { chat_id: chatId, text: "Les dons sont désactivés pour le moment." });
    return;
  }
  const btns = cfg.donation_amounts.map((n) => ({ text: `${n} ⭐`, callback_data: `don:${n}` }));
  const rows: any[] = [];
  for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
  rows.push([{ text: "✏️ Autre montant", callback_data: "don:custom" }]);
  rows.push([{ text: "❌ Annuler", callback_data: "don:cancel" }]);
  await call(tgBase, "sendMessage", {
    chat_id: chatId,
    text: cfg.donation_welcome_text || DEFAULT_WELCOME,
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

export async function sendDonationInvoice(tgBase: string, chatId: number, stars: number) {
  return call(tgBase, "sendInvoice", {
    chat_id: chatId,
    title: "Don au bot",
    description: `Don de ${stars} étoiles pour soutenir la boutique.`,
    payload: `don:${stars}:${crypto.randomUUID()}`,
    provider_token: "",
    currency: "XTR",
    prices: [{ label: "Don", amount: stars }],
  });
}

/** Callback don:<n> | don:custom. Retourne true si traité. */
export async function handleDonationCallback(sb: any, tgBase: string, cq: any): Promise<boolean> {
  const data = String(cq?.data || "");
  if (!data.startsWith("don:")) return false;
  const chatId = Number(cq.message?.chat?.id ?? cq.from?.id);
  const cfg = await loadDonationConfig(sb);
  if (!cfg.donations_enabled) {
    await call(tgBase, "answerCallbackQuery", { callback_query_id: cq.id, text: "Dons désactivés.", show_alert: true });
    return true;
  }
  if (data === "don:custom") {
    await sb.from("telegram_interactions").update({ donation_awaiting_amount_at: new Date().toISOString() }).eq("chat_id", chatId);
    await call(tgBase, "answerCallbackQuery", { callback_query_id: cq.id });
    await call(tgBase, "sendMessage", {
      chat_id: chatId,
      text: `Envoie le nombre d'étoiles à offrir (entre ${cfg.donation_min} et ${cfg.donation_max}).`,
    });
    return true;
  }
  const n = Number(data.slice(4));
  if (!Number.isInteger(n) || n < cfg.donation_min || n > cfg.donation_max) {
    await call(tgBase, "answerCallbackQuery", { callback_query_id: cq.id, text: "Montant invalide.", show_alert: true });
    return true;
  }
  await call(tgBase, "answerCallbackQuery", { callback_query_id: cq.id });
  await sendDonationInvoice(tgBase, chatId, n);
  return true;
}

/** Réponse à « Autre montant ». Retourne true si le message a été consommé. */
export async function handleDonationAmountReply(sb: any, tgBase: string, chatId: number, text: string): Promise<boolean> {
  if (!text || text.startsWith("/")) return false;
  const { data } = await sb.from("telegram_interactions").select("donation_awaiting_amount_at").eq("chat_id", chatId).maybeSingle();
  const at = data?.donation_awaiting_amount_at ? new Date(data.donation_awaiting_amount_at).getTime() : 0;
  if (!at || Date.now() - at > 10 * 60_000) return false;
  const cfg = await loadDonationConfig(sb);
  const n = Number(text.trim());
  if (!Number.isInteger(n) || n < cfg.donation_min || n > cfg.donation_max) {
    await call(tgBase, "sendMessage", {
      chat_id: chatId,
      text: `Montant invalide. Envoie un nombre entier entre ${cfg.donation_min} et ${cfg.donation_max}.`,
    });
    return true;
  }
  await sb.from("telegram_interactions").update({ donation_awaiting_amount_at: null }).eq("chat_id", chatId);
  await sendDonationInvoice(tgBase, chatId, n);
  return true;
}

export async function handlePreCheckout(sb: any, tgBase: string, q: any) {
  const payload = String(q?.invoice_payload || "");
  const cfg = await loadDonationConfig(sb);
  const ok = payload.startsWith("don:") && q?.currency === "XTR" && cfg.donations_enabled;
  await call(tgBase, "answerPreCheckoutQuery", {
    pre_checkout_query_id: q.id,
    ok,
    ...(ok ? {} : { error_message: "Les dons sont indisponibles pour le moment." }),
  });
}

/** Paiement réussi : enregistrement idempotent + remerciement. */
export async function handleSuccessfulDonation(sb: any, tgBase: string, message: any): Promise<boolean> {
  const sp = message?.successful_payment;
  if (!sp || !String(sp.invoice_payload || "").startsWith("don:")) return false;
  const chatId = Number(message.chat.id);
  const stars = Number(sp.total_amount || 0);
  const chargeId = String(sp.telegram_payment_charge_id);
  const { error } = await sb.from("telegram_star_donations").insert({
    chat_id: chatId,
    username: message.from?.username ?? null,
    stars,
    payload: String(sp.invoice_payload),
    telegram_payment_charge_id: chargeId,
    points_eligible: true, // 4.106.0 — 1 étoile = 1 point (crédit via déclencheur base)
  });
  if (error && !String(error.message).includes("duplicate")) console.error("[donations] insert:", error.message);
  if (!error) {
    const cfg = await loadDonationConfig(sb);
    const { data: row } = await sb
      .from("telegram_star_donations")
      .select("points_credited_at")
      .eq("telegram_payment_charge_id", chargeId)
      .maybeSingle();
    const pointsLine = row?.points_credited_at
      ? `\n\n🎁 <b>+${stars} points</b> ajoutés à ton compte boutique.`
      : `\n\n🎁 Tes <b>${stars} points</b> t'attendent : relie ton Telegram ou crée un compte sur la boutique pour les recevoir automatiquement.`;
    await call(tgBase, "sendMessage", {
      chat_id: chatId,
      text: (cfg.donation_thanks_text || DEFAULT_THANKS).replaceAll("{stars}", String(stars)) + (stars > 0 ? pointsLine : ""),
      parse_mode: "HTML",
    });
  }
  return true;
}
