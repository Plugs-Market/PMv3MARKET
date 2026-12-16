import { describe, it, expect } from "vitest";
import {
  chatImagePath,
  findDisallowedUrl,
  findMatchedWord,
  substituteTemplate,
} from "./discord-automation.server";

describe("tâches Discord portées sur le VPS", () => {
  it("remplace les variables des messages d'arrivée/départ", () => {
    expect(substituteTemplate("Bienvenue {mention} sur {server} ({count})", {
      mention: "<@1>", server: "PMv3", count: "42",
    })).toBe("Bienvenue <@1> sur PMv3 (42)");
    expect(substituteTemplate("{inconnu}", {})).toBe("{inconnu}");
  });

  it("détecte un mot interdit entier ou avec joker", () => {
    expect(findMatchedWord("tu es un Arnaqueur", ["arnaqueur"])).toBe("arnaqueur");
    expect(findMatchedWord("arnaqueurs partout", ["arnaq*"])).toBe("arnaq*");
    expect(findMatchedWord("classique", ["ass"])).toBeNull();
  });

  it("jokers en temps linéaire (audit F13)", () => {
    expect(findMatchedWord("un bon a-r-n-a-q-u-e", ["a*q*e"])).toBe("a*q*e");
    expect(findMatchedWord("rien ici", ["*x*y*z*"])).toBeNull();
    const evil = "a".repeat(4000);
    const t0 = Date.now();
    expect(findMatchedWord(evil, ["*a*a*a*a*a*a*a*a*a*a*b*"])).toBeNull();
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it("laisse passer les liens autorisés uniquement", () => {
    expect(findDisallowedUrl("voir https://pmv2.app/shop", ["pmv2.app"])).toBeNull();
    expect(findDisallowedUrl("voir https://evil.example/x", ["pmv2.app"])).toBe("https://evil.example/x");
  });

  it("retrouve le chemin d'un média du tchat", () => {
    expect(chatImagePath("https://x/storage/v1/object/public/chat-images/u1/a%20b.png?t=1")).toBe("u1/a b.png");
    expect(chatImagePath("https://x/autre/a.png")).toBeNull();
  });
});
