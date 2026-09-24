// 4.94.x — Résilience à la perte de SUPABASE_SERVICE_ROLE_KEY.
// La vitrine publique reste lisible avec la clé publiable ; l'admin échoue proprement.
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Client = ReturnType<typeof createClient<Database>>;

export const SERVER_KEY_MISSING_MESSAGE =
  "Connexion serveur à rétablir : republiez la boutique ou reconnectez la base.";

export class ServerKeyMissingError extends Error {
  readonly success = false;
  readonly code = "server_key_missing";
  readonly error = SERVER_KEY_MISSING_MESSAGE;
  constructor() {
    super(SERVER_KEY_MISSING_MESSAGE);
  }
}

export function isServerKeyMissing(e: unknown): boolean {
  if (e instanceof ServerKeyMissingError) return true;
  const msg = e instanceof Error ? e.message : String(e ?? "");
  return /SUPABASE_SERVICE_ROLE_KEY|Missing Supabase environment/i.test(msg);
}

export function envStatus() {
  return {
    service_role_present: !!process.env["SUPABASE_SERVICE_ROLE_KEY"],
    supabase_url_present: !!process.env["SUPABASE_URL"],
    publishable_present: !!process.env["SUPABASE_PUBLISHABLE_KEY"],
  };
}

export async function getAdminClientOrNull(): Promise<Client | null> {
  if (!process.env["SUPABASE_URL"] || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Client;
}

export async function requireAdminClient(): Promise<Client> {
  const c = await getAdminClientOrNull();
  if (!c) throw new ServerKeyMissingError();
  return c;
}

let publicClient: Client | null = null;
function createPublishableClient(): Client {
  if (publicClient) return publicClient;
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new ServerKeyMissingError();
  publicClient = createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
  return publicClient;
}

let adminSync: Client | null = null;
/** Client de lecture publique : service si disponible, sinon clé publiable (RLS anon). */
function resolvePublicRead(): Client {
  if (process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
    if (!adminSync) {
      const url = process.env["SUPABASE_URL"]!;
      const key = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
      adminSync = createClient<Database>(url, key, {
        auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
        global: {
          fetch: (input, init) => {
            const h = new Headers(init?.headers);
            if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
            h.set("apikey", key);
            return fetch(input, { ...init, headers: h });
          },
        },
      });
    }
    return adminSync;
  }
  return createPublishableClient();
}

export const publicReadClient = new Proxy({} as Client, {
  get(_, prop) {
    const c = resolvePublicRead() as unknown as Record<PropertyKey, unknown>;
    const v = c[prop];
    return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(c) : v;
  },
});
