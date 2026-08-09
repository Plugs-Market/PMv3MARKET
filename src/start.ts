import { createStart, createMiddleware } from "@tanstack/react-start";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { renderErrorPage } from "@/lib/error-page";

/**
 * Middleware d'erreur de requête : si quoi que ce soit casse pendant le rendu
 * serveur, on journalise l'erreur brute (stack conservée) et on renvoie une
 * page HTML de repli au lieu du JSON opaque `{"unhandled":true}`.
 */
const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    const status = (error as { statusCode?: number; status?: number } | null)?.statusCode
      ?? (error as { status?: number } | null)?.status;
    if (typeof status === "number") throw error;
    if (error instanceof Response) throw error;
    console.error(error);
    return {
      response: new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    } as never;
  }
});

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware],
  functionMiddleware: [attachSupabaseAuth],
}));
