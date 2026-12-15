import { describe, it, expect } from "vitest";
import { botKeyLabel, parseBotKey, supportProfileId } from "./bot-keys";

const P = "3f2a1c9e-1b2c-4d5e-8f90-123456789abc";

describe("parseBotKey (4.148.0)", () => {
  it("reconnaît exactement chaque bot", () => {
    expect(parseBotKey("main")).toBe("main");
    expect(parseBotKey("Principal")).toBe("main");
    expect(parseBotKey("secours")).toBe("backup");
    expect(parseBotKey("annonces")).toBe("announcements");
    expect(parseBotKey("announcements")).toBe("announcements");
    expect(parseBotKey("support")).toBe("support");
    expect(parseBotKey(`support:${P.toUpperCase()}`)).toBe(`support:${P}`);
  });
  it("refuse une valeur inconnue au lieu de choisir le bot principal", () => {
    expect(parseBotKey("")).toBeNull();
    expect(parseBotKey("link")).toBeNull();
    expect(parseBotKey("support:12")).toBeNull();
    expect(parseBotKey("support:../x")).toBeNull();
  });
  it("libellés et profil", () => {
    expect(botKeyLabel("announcements")).toBe("Bot Annonces");
    expect(botKeyLabel(`support:${P}`, "Léa")).toBe("Bot support · Léa");
    expect(supportProfileId(`support:${P}`)).toBe(P);
    expect(supportProfileId("support")).toBeNull();
  });
});
