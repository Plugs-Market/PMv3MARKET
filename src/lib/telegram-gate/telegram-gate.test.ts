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
