import { supabase } from "@/integrations/supabase/client";

/**
 * Wrapper autour de supabase.functions.invoke qui retry automatiquement
 * sur les erreurs transitoires d'infrastructure (503, timeout, network).
 *
 * Cause typique : cold start de l'edge runtime ou indisponibilité brève
 * (SUPABASE_EDGE_RUNTIME_ERROR / "Service is temporarily unavailable").
 */
const TRANSIENT_PATTERNS = [
  "503",
  "service is temporarily unavailable",
  "service unavailable",
  "edge_runtime_error",
  "failed to fetch",
  "networkerror",
  "timeout",
];

const isTransientError = (err: unknown): boolean => {
  if (!err) return false;
  const msg = (err as any)?.message?.toString().toLowerCase() ?? "";
  const ctxStatus = (err as any)?.context?.status;
  if (ctxStatus === 503 || ctxStatus === 504 || ctxStatus === 502) return true;
  return TRANSIENT_PATTERNS.some((p) => msg.includes(p));
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function invokeWithRetry<T = unknown>(
  functionName: string,
  options?: Parameters<typeof supabase.functions.invoke>[1],
  { retries = 2, baseDelayMs = 400 }: { retries?: number; baseDelayMs?: number } = {},
): Promise<{ data: T | null; error: any }> {
  let lastError: any = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const { data, error } = await supabase.functions.invoke(functionName, options);

    if (!error) return { data: data as T, error: null };

    lastError = error;
    if (!isTransientError(error) || attempt === retries) {
      return { data: null, error };
    }

    // Backoff exponentiel : 400ms, 800ms, 1600ms...
    await sleep(baseDelayMs * Math.pow(2, attempt));
  }

  return { data: null, error: lastError };
}
