/**
 * UI Skins registry
 *
 * Permet de proposer plusieurs identités visuelles complètes côté utilisateur
 * sans toucher à la logique métier (auth, panier, paiements, edge functions…).
 *
 * Implémentation : data-attribute `data-skin` sur <html> + feuilles de style
 * d'override par skin. Aucun composant n'est swappé → zéro risque fonctionnel.
 */

export type SkinId = "default" | "minimal";

export interface SkinDefinition {
  id: SkinId;
  name: string;
  description: string;
  /** Palette aperçu (4 couleurs) pour la sélection visuelle */
  swatches: [string, string, string, string];
}

export const SKINS: Record<SkinId, SkinDefinition> = {
  default: {
    id: "default",
    name: "Néon Cyber",
    description: "Thème original — cyan/violet, glassmorphism, Orbitron",
    swatches: ["#15192a", "#8b5cf6", "#3b82f6", "#0f172a"],
  },
  minimal: {
    id: "minimal",
    name: "Minimal",
    description: "Inspiré Apple — blanc épuré, typo nette, ombres douces",
    swatches: ["#fafbfc", "#e8ecf1", "#0d0d0d", "#3b82f6"],
  },
};

export const DEFAULT_SKIN: SkinId = "default";

export const isValidSkin = (v: unknown): v is SkinId =>
  typeof v === "string" && (v === "default" || v === "minimal");

export const SKIN_STORAGE_KEY = "ui_skin";
