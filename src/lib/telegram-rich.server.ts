/**
 * 4.123.0 — Messages enrichis Telegram (Bot API 10.3).
 * Le panel envoie une liste de blocs simples ; on les convertit en
 * `InputRichMessage.html` (format « Rich HTML » officiel) et on garde un
 * texte de repli pour l'envoi classique si Telegram refuse le message.
 */

export type RichButton = {
  label?: string;
  url?: string;
  type?: string; // url | miniapp | disabled | reply
  style?: string; // primary | success | danger
  reply?: string; // réponse privée (message éphémère)
};

export type RichBlock = {
  type: string;
  text?: string;
  size?: number;
  credit?: string;
  expandable?: boolean;
  ordered?: boolean;
  items?: string[];
  rows?: string[][];
  header?: boolean;
  compact?: boolean;
  url?: string;
  caption?: string;
  buttons?: RichButton[];
  align?: string;
};

const BLOCK_TYPES = new Set([
  "heading", "paragraph", "quote", "list", "table", "divider", "footer", "photo", "video", "buttons",
]);
const MAX_BLOCKS = 40;
const MAX_HTML = 32_000;
const MINIAPP = new Set(["miniapp", "mini_app", "webapp", "web_app", "app"]);

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Texte saisi par l'admin : échappé, puis quelques balises sûres réautorisées. */
export function richInline(raw: unknown): string {
  let s = esc(String(raw ?? "").slice(0, 4000));
  s = s.replace(/&lt;(\/?)(b|strong|i|em|u|s|code|mark|tg-spoiler)&gt;/gi, "<$1$2>");
  s = s.replace(/&lt;a href=&quot;(https?:\/\/[^&]+?)&quot;&gt;/gi, '<a href="$1">').replace(/&lt;\/a&gt;/gi, "</a>");
  return s.replace(/\r?\n/g, "<br/>");
}

const strip = (raw: unknown) => String(raw ?? "").replace(/<[^>]*>/g, "").trim();

/** Normalise et valide les blocs reçus du panel. */
export function richNormalize(raw: unknown): { blocks: RichBlock[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(raw)) return { blocks: [], errors: ["rich_blocks_not_array"] };
  if (raw.length === 0) errors.push("rich_blocks_empty");
  if (raw.length > MAX_BLOCKS) errors.push(`too_many_blocks_max_${MAX_BLOCKS}`);
  const blocks: RichBlock[] = [];
  raw.slice(0, MAX_BLOCKS).forEach((entry, i) => {
    const b = (entry ?? {}) as RichBlock;
    const type = String(b.type ?? "").toLowerCase();
    if (!BLOCK_TYPES.has(type)) return void errors.push(`block_${i}_unknown_type`);
    if (["heading", "paragraph", "quote", "footer"].includes(type) && !strip(b.text)) errors.push(`block_${i}_empty_text`);
    if ((type === "photo" || type === "video") && !/^https?:\/\//i.test(String(b.url ?? ""))) errors.push(`block_${i}_media_url_invalid`);
    if (type === "list" && !(b.items ?? []).some((x) => strip(x))) errors.push(`block_${i}_list_empty`);
    if (type === "table" && !(b.rows ?? []).length) errors.push(`block_${i}_table_empty`);
    if (type === "buttons") {
      const btns = (b.buttons ?? []).filter((x) => strip(x?.label));
      if (btns.length === 0 || btns.length > 8) errors.push(`block_${i}_buttons_1_to_8`);
    }
    blocks.push({ ...b, type });
  });
  return { blocks, errors };
}

export type RichContext = {
  /** Groupe/canal : les boutons Mini App deviennent des liens. */
  inGroup: boolean;
  origin: string;
  /** Préfixe callback des boutons « réponse privée » (ex. "eph:<job>"), sinon ces boutons sont ignorés. */
  replyPrefix?: string;
};

function buttonHtml(btn: RichButton, ctx: RichContext, index: number): string {
  const label = esc(strip(btn.label).slice(0, 64));
  if (!label) return "";
  const style = ["primary", "success", "danger"].includes(String(btn.style)) ? ` style="${btn.style}"` : "";
  const kind = String(btn.type ?? "url").toLowerCase();
  if (kind === "disabled") return `<tg-button type="disabled"${style}>${label}</tg-button>`;
  if (kind === "reply") {
    if (!ctx.replyPrefix) return `<tg-button type="disabled"${style}>${label}</tg-button>`;
    return `<tg-button type="callback_data"${style} data="${esc(`${ctx.replyPrefix}:${index}`)}">${label}</tg-button>`;
  }
  const raw = String(btn.url ?? "").trim();
  const url = /^https?:\/\//i.test(raw) ? raw : raw ? ctx.origin.replace(/\/$/, "") + raw : "";
  if (!/^https?:\/\//i.test(url)) return "";
  if (MINIAPP.has(kind) && !ctx.inGroup && url.startsWith("https://")) {
    return `<tg-button type="web_app"${style} url="${esc(url)}">${label}</tg-button>`;
  }
  return `<tg-button type="url"${style} url="${esc(url)}">${label}</tg-button>`;
}

/** Liste à plat des boutons « réponse privée », dans l'ordre des index callback. */
export function richReplyButtons(blocks: RichBlock[]): RichButton[] {
  return blocks.flatMap((b) => (b.type === "buttons" ? b.buttons ?? [] : []));
}

export function richToHtml(blocks: RichBlock[], ctx: RichContext): string {
  let btnIndex = 0;
  const parts = blocks.map((b) => {
    switch (b.type) {
      case "heading": {
        const n = Math.min(4, Math.max(1, Number(b.size) || 2));
        return `<h${n}>${richInline(b.text)}</h${n}>`;
      }
      case "paragraph":
        return `<p>${richInline(b.text)}</p>`;
      case "quote": {
        const credit = strip(b.credit) ? `<cite>${esc(strip(b.credit))}</cite>` : "";
        return b.expandable
          ? `<blockquote expandable>${richInline(b.text)}${credit}</blockquote>`
          : `<blockquote><p>${richInline(b.text)}</p>${credit}</blockquote>`;
      }
      case "list": {
        const tag = b.ordered ? "ol" : "ul";
        const items = (b.items ?? []).filter((x) => strip(x)).map((x) => `<li>${richInline(x)}</li>`).join("");
        return `<${tag}>${items}</${tag}>`;
      }
      case "table": {
        const rows = (b.rows ?? []).slice(0, 30).map((row, ri) => {
          const cell = ri === 0 && b.header ? "th" : "td";
          return `<tr>${(row ?? []).slice(0, 8).map((c) => `<${cell}>${richInline(c)}</${cell}>`).join("")}</tr>`;
        });
        return `<table${b.compact ? " compact" : ""}>${rows.join("")}</table>`;
      }
      case "divider":
        return "<hr/>";
      case "footer":
        return `<footer>${richInline(b.text)}</footer>`;
      case "photo":
      case "video": {
        const cap = strip(b.caption) ? `<figcaption>${richInline(b.caption)}</figcaption>` : "";
        const tag = b.type === "photo" ? `<img src="${esc(String(b.url))}"/>` : `<video src="${esc(String(b.url))}"></video>`;
        return `<figure>${tag}${cap}</figure>`;
      }
      case "buttons": {
        const align = ["left", "center", "right"].includes(String(b.align)) ? ` align="${b.align}"` : "";
        const html = (b.buttons ?? []).map((x) => buttonHtml(x, ctx, btnIndex++)).filter(Boolean).join("");
        return html ? `<tg-button-row${align}>${html}</tg-button-row>` : "";
      }
      default:
        return "";
    }
  });
  return parts.filter(Boolean).join("\n").slice(0, MAX_HTML);
}

/** Texte classique (HTML Telegram simple) utilisé si le message enrichi est refusé. */
export function richFallbackText(blocks: RichBlock[]): string {
  const lines: string[] = [];
  for (const b of blocks) {
    if (b.type === "heading") lines.push(`<b>${esc(strip(b.text))}</b>`);
    else if (b.type === "paragraph" || b.type === "footer") lines.push(esc(strip(b.text)));
    else if (b.type === "quote") lines.push(`<blockquote>${esc(strip(b.text))}</blockquote>`);
    else if (b.type === "list") (b.items ?? []).forEach((x, i) => strip(x) && lines.push(`${b.ordered ? `${i + 1}.` : "•"} ${esc(strip(x))}`));
    else if (b.type === "table") (b.rows ?? []).forEach((r) => lines.push(esc((r ?? []).map(strip).join(" | "))));
    else if (b.type === "divider") lines.push("──────────");
  }
  return lines.join("\n").slice(0, 4000);
}

/** Médias des blocs, pour le repli classique. */
export function richFallbackMedia(blocks: RichBlock[]): { url: string; type: string }[] {
  return blocks
    .filter((b) => (b.type === "photo" || b.type === "video") && /^https?:\/\//i.test(String(b.url ?? "")))
    .slice(0, 10)
    .map((b) => ({ url: String(b.url), type: b.type }));
}

/** Boutons des blocs, au format classique du panel (repli). */
export function richFallbackButtons(blocks: RichBlock[]): Record<string, unknown>[] {
  return richReplyButtons(blocks).map((b) => ({ ...b }));
}
