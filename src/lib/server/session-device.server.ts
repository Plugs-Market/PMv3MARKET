/**
 * Kit 4.99.0 — Fiche appareil alignée sur PMv2 TOOLS (server-only).
 * Toute erreur est silencieuse : la collecte ne bloque jamais la page.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { encrypt } from "@/lib/server/track-ip.server";
import { hashSessionToken, legacySessionTokenHash } from "@/lib/server/session.server";
import { verifyInitData } from "@/lib/server/telegram-verify.server";

const db = () => supabaseAdmin as any;

const DEVICE_KEYS = [
  "platform", "language", "timezone", "screen", "color_depth", "memory", "cpu_cores", "touch_points",
  "telegram_version", "telegram_platform", "os_version", "gpu", "gpu_vendor",
  "canvas_hash", "webgl_hash", "audio_hash", "hardware_hash",
] as const;

export type SessionSource = "site" | "telegram" | "discord";

function filterDevice(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of DEVICE_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 160);
  }
  return out;
}

async function sha256Hex(v: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

let sharedKey: { value: string | null; at: number } | null = null;
async function getSharedIndexKey(): Promise<string | null> {
  // 4.99.1 — cache maximal 10 min (rotation prise en compte sans redémarrage).
  if (sharedKey && Date.now() - sharedKey.at < (sharedKey.value ? 10 : 2) * 60_000) return sharedKey.value;
  let value: string | null = null;
  try {
    const apiKey = process.env["LICENSE_API_KEY"];
    if (apiKey) {
      const { licensePanelUrl } = await import("@/lib/license.server");
      const res = await fetch(`${licensePanelUrl()}/api/public/license/shared-index-key`, {
        method: "POST", headers: { "x-api-key": apiKey, "content-type": "application/json" }, body: "{}",
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const j = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        const k = j?.["key"] ?? j?.["shared_index_key"];
        if (typeof k === "string" && k) value = k;
      }
    }
  } catch { /* clé indisponible */ }
  sharedKey = { value, at: Date.now() };
  return value;
}

async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function resolveSiteUser(token: unknown): Promise<string | null> {
  if (typeof token !== "string" || !token) return null;
  const { data } = await db().from("session_tokens").select("user_id, expires_at")
    .in("token_hash", [await hashSessionToken(token), await legacySessionTokenHash(token)]).maybeSingle();
  return data && new Date(data.expires_at) > new Date() ? (data.user_id as string) : null;
}

export async function recordSessionDevice(opts: {
  source: SessionSource; device: unknown; ip: string | null; userAgent: string;
  initData?: string; sessionToken?: unknown;
}): Promise<{ ok: boolean }> {
  try {
    const { ip } = opts;
    if (!ip) return { ok: false };
    const device = filterDevice(opts.device);
    let subjectKey: string | null = null;
    let userId: string | null = null;
    let chatId: number | null = null;

    if (opts.source === "telegram") {
      const tg = opts.initData ? await verifyInitData(opts.initData) : null;
      const id = Number(tg?.id);
      if (!Number.isFinite(id) || id <= 0) return { ok: false };
      chatId = id; subjectKey = `tg:${id}`;
    } else {
      // "site" et "discord" : compte lu depuis la session serveur de la boutique.
      userId = await resolveSiteUser(opts.sessionToken);
      if (!userId) return { ok: false };
      subjectKey = `user:${userId}`;
    }

    const ua = opts.userAgent.slice(0, 1024);
    const ipHash = await sha256Hex(ip);
    const uaHash = ua ? await sha256Hex(ua) : "";
    const hw = device["hardware_hash"] ?? null;
    const deviceHash = hw ? await sha256Hex(`hw:${hw}:${uaHash}`) : null;
    const now = new Date().toISOString();

    let sharedHw: string | null = null, sharedModel: string | null = null, sharedIp: string | null = null;
    const key = await getSharedIndexKey();
    if (key) {
      if (hw) sharedHw = await hmacHex(key, "hw:" + hw);
      const parts = [device["platform"] ?? "", device["screen"] ?? "", device["gpu"] ?? ""];
      if (parts.filter(Boolean).length >= 2) sharedModel = await hmacHex(key, "model:" + parts.join("|"));
      sharedIp = await hmacHex(key, "ip:" + ip);
    }

    const patch: Record<string, unknown> = {
      last_seen_at: now, source: opts.source,
      ip_encrypted: await encrypt(ip),
      user_agent_encrypted: ua ? await encrypt(ua) : null,
      device_encrypted: await encrypt(JSON.stringify(device)),
      hardware_hash: hw,
      shared_hw_index: sharedHw, shared_model_index: sharedModel, shared_ip_index: sharedIp,
    };

    let q = db().from("user_session_history").select("id, seen_count")
      .eq("subject_key", subjectKey).eq("ip_hash", ipHash);
    q = deviceHash ? q.eq("device_hash", deviceHash) : q.is("device_hash", null);
    const { data: existing } = await q.order("last_seen_at", { ascending: false }).limit(1).maybeSingle();

    let sessionId: string | null = null;
    if (existing?.id) {
      await db().from("user_session_history").update({ ...patch, seen_count: (existing.seen_count || 1) + 1 }).eq("id", existing.id);
      sessionId = existing.id;
    } else {
      const { data: ins } = await db().from("user_session_history").insert({
        ...patch, subject_key: subjectKey, user_id: userId, telegram_chat_id: chatId,
        ip_hash: ipHash, ua_hash: uaHash, device_hash: deviceHash,
        first_seen_at: now, seen_count: 1,
      }).select("id").maybeSingle();
      sessionId = ins?.id ?? null;
    }

    if (sessionId) {
      const since = new Date(Date.now() - 10_000).toISOString();
      const { data: recent } = await db().from("user_session_events").select("id")
        .eq("session_id", sessionId).eq("source", opts.source).gte("created_at", since).limit(1);
      if (!recent?.length) await db().from("user_session_events").insert({ session_id: sessionId, source: opts.source });
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
