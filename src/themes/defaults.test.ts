import { describe, expect, it } from "vitest";
import { BASE_THEME_SLUG, DEFAULT_THEME_SLUG } from "./defaults";

describe("thème initial des nouvelles boutiques", () => {
  it("choisit Bulles en l’absence de choix enregistré", () => {
    expect(DEFAULT_THEME_SLUG).toBe("bubbles");
  });
  it("conserve Neon comme base indépendante du défaut vitrine", () => {
    expect(BASE_THEME_SLUG).toBe("neon");
  });
});