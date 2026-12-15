import { describe, expect, it } from "vitest";
import {
  defaultBotMenuSettings,
  desiredMenuButton,
  parseBotMenuSettings,
  readBotMenuSettings,
  rewriteCommandAlias,
  sameMenuButton,
  telegramCommandList,
} from "./bot-menu-settings";

describe("réglages du bouton de menu et des commandes", () => {
  it("valeurs par défaut = liste d'origine", () => {
    expect(telegramCommandList(defaultBotMenuSettings()).map((c) => c.command)).toEqual(["start", "donation", "install"]);
  });

  it("valide, renomme et masque", () => {
    const p = parseBotMenuSettings({
      menu_button: { enabled: true, text: "  🛍️ PMv3 " },
      commands: {
        enabled: true,
        items: [
          { key: "donation", command: "/Dons", description: "Faire un don" },
          { key: "install", enabled: false },
        ],
      },
    });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.settings.menu_button.text).toBe("🛍️ PMv3");
    expect(telegramCommandList(p.settings)).toEqual([
      { command: "start", description: "Ouvrir la boutique" },
      { command: "dons", description: "Faire un don" },
    ]);
  });

  it("refuse les valeurs invalides au lieu de les corriger", () => {
    expect(parseBotMenuSettings({ commands: { items: [{ key: "start", command: "go" }] } })).toEqual({ ok: false, error: "start_not_renamable" });
    expect(parseBotMenuSettings({ commands: { items: [{ key: "install", command: "start" }] } }).ok).toBe(false);
    expect(parseBotMenuSettings({ commands: { items: [{ key: "install", command: "a-b" }] } }).ok).toBe(false);
    expect(parseBotMenuSettings({ commands: { items: [{ key: "install", command: "donation" }] } })).toEqual({ ok: false, error: "duplicate_command_name" });
    expect(parseBotMenuSettings({ commands: { items: [{ key: "install", description: "" }] } }).ok).toBe(false);
    expect(parseBotMenuSettings({ commands: { items: [{ key: "other" }] } }).ok).toBe(false);
    expect(parseBotMenuSettings({ commands: { items: [{ key: "install", command: "don" }] } })).toEqual({ ok: false, error: "reserved_command_name:install" });
    expect(parseBotMenuSettings({ commands: { items: [{ key: "donation", command: "cancel" }] } }).ok).toBe(false);
    expect(parseBotMenuSettings({ commands: { items: [{ key: "donation", command: "don" }] } }).ok).toBe(true);
    expect(parseBotMenuSettings({ menu_button: { text: "x".repeat(65) } }).ok).toBe(false);
    expect(parseBotMenuSettings({ menu_button: { text: "a\nb" } }).ok).toBe(false);
    expect(readBotMenuSettings({ menu_button: { text: "" } })).toBeNull();
    expect(readBotMenuSettings(null)).toBeNull();
  });

  it("liste vide si les commandes sont désactivées", () => {
    const s = defaultBotMenuSettings();
    s.commands.enabled = false;
    expect(telegramCommandList(s)).toEqual([]);
  });

  it("ramène une commande renommée à la commande intégrée", () => {
    const p = parseBotMenuSettings({ commands: { items: [{ key: "donation", command: "dons" }, { key: "install", command: "app", enabled: false }] } });
    if (!p.ok) throw new Error(p.error);
    expect(rewriteCommandAlias("/dons", p.settings)).toBe("/donation");
    expect(rewriteCommandAlias("/DONS@mon_bot", p.settings)).toBe("/donation@mon_bot");
    expect(rewriteCommandAlias("/app x", p.settings)).toBe("/install x");
    expect(rewriteCommandAlias("/donsx", p.settings)).toBe("/donsx");
    expect(rewriteCommandAlias("/install", p.settings)).toBe("/install");
    expect(rewriteCommandAlias("/dons", null)).toBe("/dons");
    expect(rewriteCommandAlias("bonjour", p.settings)).toBe("bonjour");
  });

  it("bouton : adresse du site, texte gardé si jamais enregistré, retiré si désactivé", () => {
    const cur = { type: "web_app", text: "🛍️ PMv3", web_app: { url: "https://pmv2.fr/" } };
    const d = desiredMenuButton(null, "https://pmv2.app/", cur);
    expect(d).toEqual({ type: "web_app", text: "🛍️ PMv3", web_app: { url: "https://pmv2.app/" } });
    expect(sameMenuButton(cur, d)).toBe(false);
    expect(sameMenuButton({ ...cur, web_app: { url: "https://pmv2.app/" } }, d)).toBe(true);
    expect(desiredMenuButton(null, "https://a.app", { type: "commands" })).toEqual({ type: "web_app", text: "🛍️ BOUTIQUE", web_app: { url: "https://a.app/" } });
    const s = defaultBotMenuSettings("Ouvrir");
    expect(desiredMenuButton(s, "https://a.app", cur)).toMatchObject({ text: "Ouvrir" });
    s.menu_button.enabled = false;
    expect(desiredMenuButton(s, "https://a.app", cur)).toEqual({ type: "default" });
    expect(sameMenuButton({ type: "default" }, { type: "default" })).toBe(true);
  });
});
