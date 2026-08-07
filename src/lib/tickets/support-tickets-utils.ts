// Helpers partagés par les server functions tickets.
// Ils vivent hors du module *.functions.ts : la transformation
// `?tss-serverfn-split` supprime les déclarations voisines des handlers.
export const str = (v: unknown) => (typeof v === "string" ? v : "");
