// Keeps background work alive after a Response is returned on Cloudflare Workers.
// Falls back to a plain detached promise on Node (dev server).
export async function keepAlive(p: Promise<unknown>): Promise<void> {
  const guarded = p.catch((e) => console.error("background task error", e));
  try {
    const spec = "cloudflare:workers";
    const mod: any = await import(/* @vite-ignore */ spec);
    if (typeof mod?.waitUntil === "function") { mod.waitUntil(guarded); return; }
  } catch { /* not on workerd */ }
  const er = (globalThis as any).EdgeRuntime;
  if (er?.waitUntil) { er.waitUntil(guarded); return; }
  void guarded;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
