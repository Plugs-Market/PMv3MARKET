// Interrupteur global : chaque outil MCP peut être désactivé à tout moment
// depuis le panel admin. Le serveur interroge l'état (cache 15 s) avant
// d'exécuter un outil et renvoie une erreur claire s'il est désactivé.
// La lecture est exécutée directement dans le runtime serveur TanStack ;
// l'ancienne Edge Function mcp-tool-state reste disponible pour compatibilité.

import { getDisabledMcpTools } from "./mcp-tool-state.server";

let cache: { at: number; disabled: Set<string> } | null = null;
let inflight: Promise<Set<string>> | null = null;
const TTL_MS = 15_000;

async function disabledTools(): Promise<Set<string>> {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) return cache.disabled;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const set = await getDisabledMcpTools();
      cache = { at: Date.now(), disabled: set };
      return set;
    } catch (error) {
      // En cas d'indisponibilité, ne pas bloquer les outils existants.
      console.error("[mcp] lecture de l'état des outils indisponible", error);
      const set = cache?.disabled ?? new Set<string>();
      cache = { at: Date.now(), disabled: set };
      return set;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Vide le cache (utile après un changement de réglage). */
export function resetToolStateCache() {
  cache = null;
}

type AnyTool = { name: string; handler: (...args: any[]) => any };

/** Enveloppe un outil pour refuser son exécution s'il est désactivé. */
export function gateTool<T extends AnyTool>(tool: T): T {
  const original = tool.handler;
  return {
    ...tool,
    handler: async (...args: any[]) => {
      const disabled = await disabledTools();
      if (disabled.has(tool.name)) {
        return {
          content: [
            {
              type: "text" as const,
              text: `L'outil « ${tool.name} » est actuellement désactivé par l'administrateur de la boutique. Aucune donnée n'est accessible via cette fonction.`,
            },
          ],
          isError: true,
        };
      }
      return await original(...args);
    },
  } as T;
}

/** Enveloppe une liste d'outils. */
export function gateTools<T extends AnyTool>(tools: T[]): T[] {
  return tools.map(gateTool);
}
