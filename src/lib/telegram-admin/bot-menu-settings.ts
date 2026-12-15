/**
 * Kit 4.149.0 — Bouton de menu (Mini App) et commandes « / » du bot principal.
 *
 * Réglages enregistrés dans telegram_config.bot_menu_settings (jsonb, null = jamais enregistrés)
 * et envoyés au bot à chaque redéploiement du webhook. Module pur (aucun accès réseau ni base) :
 * partagé par le pont (lecture / enregistrement / envoi) et le webhook (commandes renommées).
 */

export const BOT_COMMAND_KEYS = ["start", "donation", "install"] as const;
export type BotCommandKey = (typeof BOT_COMMAND_KEYS)[number];

export type BotCommandItem = {
  /** Commande intégrée traitée par le bot (ne change jamais). */
  key: BotCommandKey;
  /** Affichée dans le menu « / » de Telegram. */
  enabled: boolean;
  /** Nom saisi par l'utilisateur (sans « / ») ; « start » ne se renomme pas. */
  command: string;
  description: string;
};

export type BotMenuSettings = {
  menu_button: { enabled: boolean; text: string };
  commands: { enabled: boolean; items: BotCommandItem[] };
};

export const DEFAULT_MENU_BUTTON_TEXT = "🛍️ BOUTIQUE";
export const MENU_BUTTON_TEXT_MAX = 64;
export const COMMAND_NAME_RE = /^[a-z0-9_]{1,32}$/;
export const COMMAND_DESCRIPTION_MAX = 256;

/**
 * Noms déjà compris par le bot : réservés à leur commande (« don » = dons) ou interdits
 * (« cancel » / « skip » servent à la saisie d'un avis).
 */
export const RESERVED_COMMAND_NAMES: Record<string, BotCommandKey | null> = {
  don: "donation",
  donnation: "donation",
  cancel: null,
  skip: null,
};

export function isReservedCommandName(name: string, key: BotCommandKey): boolean {
  return name in RESERVED_COMMAND_NAMES && RESERVED_COMMAND_NAMES[name] !== key;
}

/** Liste d'origine (identique à MAIN_BOT_COMMANDS, kit 4.105.2). */
export const DEFAULT_BOT_COMMANDS: Record<BotCommandKey, string> = {
  start: "Ouvrir la boutique",
  donation: "Faire un don en étoiles ⭐",
  install: "Installer l'application 📲",
};

const chars = (s: string) => Array.from(s).length;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function defaultBotMenuSettings(menuText = DEFAULT_MENU_BUTTON_TEXT): BotMenuSettings {
  return {
    menu_button: { enabled: true, text: menuText },
    commands: {
      enabled: true,
      items: BOT_COMMAND_KEYS.map((key) => ({ key, enabled: true, command: key, description: DEFAULT_BOT_COMMANDS[key] })),
    },
  };
}

type Parsed = { ok: true; settings: BotMenuSettings } | { ok: false; error: string };

/**
 * Validation stricte (enregistrement depuis le panel). Une commande absente reprend sa valeur
 * par défaut ; une valeur fournie mais invalide est refusée (jamais corrigée en silence).
 */
export function parseBotMenuSettings(input: unknown): Parsed {
  if (!isObj(input)) return { ok: false, error: "invalid_settings" };
  const out = defaultBotMenuSettings();

  const mb = input["menu_button"];
  if (mb !== undefined) {
    if (!isObj(mb)) return { ok: false, error: "invalid_menu_button" };
    if (typeof mb["enabled"] === "boolean") out.menu_button.enabled = mb["enabled"];
    const text = typeof mb["text"] === "string" ? mb["text"].trim() : "";
    if (mb["text"] !== undefined) {
      if (!text || chars(text) > MENU_BUTTON_TEXT_MAX || /[\r\n]/.test(text)) return { ok: false, error: "invalid_menu_button_text" };
      out.menu_button.text = text;
    }
  }

  const cm = input["commands"];
  if (cm !== undefined) {
    if (!isObj(cm)) return { ok: false, error: "invalid_commands" };
    if (typeof cm["enabled"] === "boolean") out.commands.enabled = cm["enabled"];
    if (cm["items"] !== undefined) {
      if (!Array.isArray(cm["items"])) return { ok: false, error: "invalid_commands" };
      const seenKeys = new Set<string>();
      for (const raw of cm["items"]) {
        if (!isObj(raw)) return { ok: false, error: "invalid_command" };
        const key = raw["key"];
        if (typeof key !== "string" || !(BOT_COMMAND_KEYS as readonly string[]).includes(key)) {
          return { ok: false, error: "unknown_command_key" };
        }
        if (seenKeys.has(key)) return { ok: false, error: "duplicate_command_key" };
        seenKeys.add(key);
        const item = out.commands.items.find((i) => i.key === key)!;
        if (typeof raw["enabled"] === "boolean") item.enabled = raw["enabled"];
        if (raw["command"] !== undefined) {
          const name = typeof raw["command"] === "string" ? raw["command"].trim().replace(/^\//, "").toLowerCase() : "";
          if (!COMMAND_NAME_RE.test(name)) return { ok: false, error: "invalid_command_name:" + key };
          if (key === "start" && name !== "start") return { ok: false, error: "start_not_renamable" };
          if (key !== "start" && name === "start") return { ok: false, error: "invalid_command_name:" + key };
          if (isReservedCommandName(name, key as BotCommandKey)) return { ok: false, error: "reserved_command_name:" + key };
          item.command = name;
        }
        if (raw["description"] !== undefined) {
          const d = typeof raw["description"] === "string" ? raw["description"].trim() : "";
          if (!d || chars(d) > COMMAND_DESCRIPTION_MAX || /[\r\n]/.test(d)) {
            return { ok: false, error: "invalid_command_description:" + key };
          }
          item.description = d;
        }
      }
    }
    const names = out.commands.items.map((i) => i.command);
    if (new Set(names).size !== names.length) return { ok: false, error: "duplicate_command_name" };
  }
  return { ok: true, settings: out };
}

/** Lecture tolérante de la valeur enregistrée : null si jamais enregistrée ou illisible. */
export function readBotMenuSettings(raw: unknown): BotMenuSettings | null {
  if (raw === null || raw === undefined) return null;
  const p = parseBotMenuSettings(raw);
  return p.ok ? p.settings : null;
}

/** Commandes envoyées à Telegram (setMyCommands) ; vide = liste retirée. */
export function telegramCommandList(s: BotMenuSettings): { command: string; description: string }[] {
  if (!s.commands.enabled) return [];
  return s.commands.items.filter((i) => i.enabled).map((i) => ({ command: i.command, description: i.description }));
}

/**
 * Commande renommée → commande intégrée (« /boutique@bot x » → « /start x » si start s'appelait
 * ainsi). Les anciens noms restent compris. Une commande masquée du menu reste traitée.
 */
export function rewriteCommandAlias(text: string, s: BotMenuSettings | null): string {
  if (!s || !text.startsWith("/")) return text;
  const m = /^\/([A-Za-z0-9_]{1,32})(@\S+)?(?=\s|$)/.exec(text);
  if (!m) return text;
  const name = m[1]!.toLowerCase();
  const item = s.commands.items.find((i) => i.command === name && i.command !== i.key);
  if (!item) return text;
  return `/${item.key}${m[2] ?? ""}${text.slice(m[0].length)}`;
}

export type MenuButton = { type: "web_app"; text: string; web_app: { url: string } } | { type: "default" } | { type: "commands" };

/**
 * Bouton voulu. Réglages jamais enregistrés (null) : bouton actif, texte actuel du bot gardé
 * s'il en a un (réglé dans BotFather ou par un ancien kit), adresse toujours celle du site.
 */
export function desiredMenuButton(s: BotMenuSettings | null, siteUrl: string, current: unknown): MenuButton {
  if (s && !s.menu_button.enabled) return { type: "default" };
  const cur = isObj(current) ? current : null;
  const curText = cur && cur["type"] === "web_app" && typeof cur["text"] === "string" ? cur["text"].trim() : "";
  const text = s ? s.menu_button.text : curText || DEFAULT_MENU_BUTTON_TEXT;
  return { type: "web_app", text, web_app: { url: `${siteUrl.replace(/\/+$/, "")}/` } };
}

export function sameMenuButton(current: unknown, desired: MenuButton): boolean {
  if (!isObj(current)) return false;
  if (desired.type !== "web_app") return current["type"] === desired.type;
  const wa = isObj(current["web_app"]) ? current["web_app"] : null;
  return current["type"] === "web_app" && current["text"] === desired.text && wa?.["url"] === desired.web_app.url;
}
