import { describe, it, expect } from "vitest";
import { botTargets } from "./telegram-gate.server";

describe("botTargets (4.67.0)", () => {
  it("conserve le lien du bot de secours enregistré", () => {
    const out = botTargets({
      subscription_bot_targets: [
        { kind: "backup", username: "secours_bot", url: "https://t.me/secours_bot?start=sub", button_label: "Secours" },
      ],
    });
    expect(out).toEqual([
      { kind: "backup", button_label: "Secours", username: "secours_bot", url: "https://t.me/secours_bot?start=sub" },
    ]);
  });

  it("sépare strictement main et backup", () => {
    const out = botTargets({
      subscription_bot_targets: [
        { kind: "main", username: "main_bot", url: "https://t.me/main_bot?start=sub" },
        { kind: "secours", username: "backup_bot", url: "https://t.me/backup_bot?start=sub" },
      ],
    });
    expect(out.map((b) => b.kind)).toEqual(["main", "backup"]);
    expect(out[1]!.url).toBe("https://t.me/backup_bot?start=sub");
  });

  it("gère l'absence de pseudo sans retomber sur un autre bot", () => {
    const out = botTargets({ subscription_bot_targets: [{ bot_kind: "backup", button_label: "Secours" }] });
    expect(out[0]).toMatchObject({ kind: "backup", username: undefined, url: undefined });
  });

  it("conserve bot_kind des boutons et récupère l'URL enregistrée", () => {
    const out = botTargets({
      subscription_buttons: [{ type: "bot", bot_kind: "backup", text: "Secours" }],
      subscription_bot_targets: [{ kind: "backup", username: "backup_bot", url: "https://t.me/backup_bot?start=sub" }],
    });
    expect(out).toEqual([
      { kind: "backup", button_label: "Secours", username: "backup_bot", url: "https://t.me/backup_bot?start=sub" },
    ]);
  });
});

describe("botTargets (4.148.0) : tous les bots de la boutique", () => {
  const P = "3f2a1c9e-1b2c-4d5e-8f90-123456789abc";
  it("garde Annonces, support et profil secrétariat sans les rabattre sur le bot principal", () => {
    const out = botTargets({
      subscription_buttons: [
        { type: "bot", bot_kind: "announcements", text: "Annonces" },
        { type: "bot", bot_kind: "support", text: "Support" },
        { type: "bot", bot_kind: `support:${P}`, text: "Profil" },
      ],
      subscription_bot_targets: [{ kind: `support:${P}`, username: "profil_bot", url: "https://t.me/profil_bot?start=sub" }],
    });
    expect(out.map((b) => b.kind)).toEqual(["announcements", "support", `support:${P}`]);
    expect(out[2]!.url).toBe("https://t.me/profil_bot?start=sub");
    expect(out[0]!.url).toBeUndefined();
  });
});
