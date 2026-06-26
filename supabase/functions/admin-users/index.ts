import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashSessionToken, legacySessionTokenHash } from "../_shared/session-crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function hashTokenSHA256(value: string): Promise<string> {
  return await hashSessionToken(value);
}

async function getAesKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function decryptAes(b64: string): Promise<string> {
  const key = await getAesKey();
  const combined = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}



async function validateSession(supabase: ReturnType<typeof createClient>, token: string | null): Promise<{ id: string; grade: string } | null> {
  if (!token) return null;

  const tokenHash = await hashTokenSHA256(token);

  const { data: session, error } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .in("token_hash", [tokenHash, await legacySessionTokenHash(token)])
    .maybeSingle();

  if (error || !session) return null;

  // Check expiry
  if (new Date(session.expires_at) < new Date()) {
    await supabase.from("session_tokens").delete().in("token_hash", [tokenHash, await legacySessionTokenHash(token)]);
    return null;
  }

  const { data: user, error: userError } = await supabase
    .from("app_users")
    .select("id, grade")
    .eq("id", session.user_id)
    .maybeSingle();

  if (userError || !user) return null;
  return user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { action, target_user_id, target_chat_id, target_subject_key, new_grade, new_grades, new_balance, session_token, target_visitor_id, ban_reason, ban_until, visitor_uid: lookup_visitor_uid, fp_combined_hash: lookup_fp_combined_hash, device_hash: lookup_device_hash } = await req.json();

    const admin = await validateSession(supabase, session_token || null);

    if (!admin || (admin.grade !== "Admin")) {
      return new Response(
        JSON.stringify({ error: "Accès refusé" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "get_stats") {
      const { count: totalUsers } = await supabase.from("app_users").select("*", { count: "exact", head: true });
      const { count: admins } = await supabase.from("app_users").select("*", { count: "exact", head: true }).eq("grade", "Admin");
      const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
      const { count: recentSignups } = await supabase.from("app_users").select("*", { count: "exact", head: true }).gte("created_at", sevenDaysAgo);
      const { count: telegramLinked } = await supabase.from("app_users").select("*", { count: "exact", head: true }).not("telegram_id", "is", null);

      const stats = {
        totalUsers: totalUsers || 0,
        admins: admins || 0,
                members: (totalUsers || 0) - (admins || 0),
        recentSignups: recentSignups || 0,
        telegramLinked: telegramLinked || 0,
      };

      return new Response(
        JSON.stringify({ success: true, stats }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "list_users") {
      const { count: totalCount } = await supabase
        .from("app_users")
        .select("*", { count: "exact", head: true });

      // Pagination pour contourner la limite par défaut (1000 lignes) de PostgREST
      const PAGE_SIZE = 1000;
      let users: any[] = [];
      let from = 0;
      while (true) {
        const { data: page, error } = await supabase
          .from("app_users")
          .select("id, username, grade, grades, telegram_id, created_at, balance_eur, last_ip, last_ip_at, last_user_agent, is_banned, ban_reason, ban_until, banned_at")
          .order("last_ip_at", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        if (!page || page.length === 0) break;
        users = users.concat(page);
        if (page.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      // Decrypt last_ip + last_user_agent (fallback for legacy plaintext values)
      const decryptedUsers = await Promise.all(
        (users || []).map(async (u: any) => {
          const out: any = { ...u };
          if (u.last_ip) {
            try { out.last_ip = await decryptAes(u.last_ip); } catch {}
          }
          if (u.last_user_agent) {
            try { out.last_user_agent = await decryptAes(u.last_user_agent); } catch {}
          }
          return out;
        })
      );

      // Attach latest fingerprint per user from session history
      const userIds = decryptedUsers.map((u: any) => u.id).filter(Boolean);
      if (userIds.length) {
        const { data: fpRows } = await supabase
          .from("user_session_history")
          .select("user_id, visitor_uid, fp_combined_hash, device_hash, last_seen_at")
          .in("user_id", userIds)
          .not("fp_combined_hash", "is", null)
          .order("last_seen_at", { ascending: false });
        const fpMap = new Map<string, { fp: string | null; uid: string | null; dev: string | null }>();
        for (const r of fpRows || []) {
          const uid = r.user_id as string;
          if (!uid || fpMap.has(uid)) continue;
          fpMap.set(uid, { fp: (r as any).fp_combined_hash ?? null, uid: (r as any).visitor_uid ?? null, dev: (r as any).device_hash ?? null });
        }
        for (const u of decryptedUsers) {
          const m = fpMap.get(u.id);
          u.fp_combined_hash = m?.fp ?? null;
          u.visitor_uid = m?.uid ?? null;
          u.device_hash = m?.dev ?? null;
        }

      }

      return new Response(
        JSON.stringify({ success: true, users: decryptedUsers, totalCount: totalCount || 0 }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "list_banned_users") {
      const { count: totalCount } = await supabase
        .from("app_users")
        .select("*", { count: "exact", head: true })
        .eq("is_banned", true);

      const PAGE_SIZE = 1000;
      let users: any[] = [];
      let from = 0;
      while (true) {
        const { data: page, error } = await supabase
          .from("app_users")
          .select("id, username, grade, grades, telegram_id, created_at, balance_eur, last_ip, last_ip_at, last_user_agent, banned_at, ban_until, ban_reason")
          .eq("is_banned", true)
          .order("banned_at", { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        if (!page || page.length === 0) break;
        users = users.concat(page);
        if (page.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      const decryptedUsers = await Promise.all(
        (users || []).map(async (u: any) => {
          const out: any = { ...u };
          if (u.last_ip) {
            try { out.last_ip = await decryptAes(u.last_ip); } catch {}
          }
          if (u.last_user_agent) {
            try { out.last_user_agent = await decryptAes(u.last_user_agent); } catch {}
          }
          return out;
        })
      );

      return new Response(
        JSON.stringify({ success: true, users: decryptedUsers, totalCount: totalCount || 0 }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "list_sessions") {
      if (!target_user_id && !target_chat_id && !target_subject_key) {
        return new Response(
          JSON.stringify({ error: "Paramètres manquants" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      let query = supabase
        .from("user_session_history")
        .select("id, ip_encrypted, user_agent_encrypted, first_seen_at, last_seen_at, seen_count, user_id, telegram_chat_id, visitor_uid, fp_canvas_hash, fp_webgl_hash, fp_audio_hash, fp_combined_hash, device_hash")
        .order("last_seen_at", { ascending: false })
        .limit(500);
      if (target_subject_key) query = query.eq("subject_key", String(target_subject_key));
      else if (target_user_id) query = query.eq("user_id", target_user_id);
      else if (target_chat_id) query = query.eq("telegram_chat_id", Number(target_chat_id));
      const { data: rows, error } = await query;
      if (error) throw error;

      // Pré-calcul des compteurs de partage (nombre de subjects distincts par UID/FP/Device)
      const uniqUids = Array.from(new Set((rows || []).map((r: any) => r.visitor_uid).filter(Boolean)));
      const uniqFps  = Array.from(new Set((rows || []).map((r: any) => r.fp_combined_hash).filter(Boolean)));
      const uniqDevs = Array.from(new Set((rows || []).map((r: any) => r.device_hash).filter(Boolean)));
      const uidShared = new Map<string, number>();
      const fpShared  = new Map<string, number>();
      const devShared = new Map<string, number>();
      const computeShared = async (col: string, values: string[], target: Map<string, number>) => {
        if (values.length === 0) return;
        const { data: agg } = await supabase
          .from("user_session_history")
          .select(`${col}, subject_key, user_id, telegram_chat_id`)
          .in(col, values);
        const groups = new Map<string, Set<string>>();
        for (const r of agg || []) {
          const key = String((r as any)[col]);
          const subj = (r as any).user_id
            ? `u:${(r as any).user_id}`
            : (r as any).telegram_chat_id
              ? `t:${(r as any).telegram_chat_id}`
              : `s:${(r as any).subject_key}`;
          if (!groups.has(key)) groups.set(key, new Set());
          groups.get(key)!.add(subj);
        }
        for (const [k, set] of groups) target.set(k, set.size);
      };
      await Promise.all([
        computeShared("visitor_uid", uniqUids as string[], uidShared),
        computeShared("fp_combined_hash", uniqFps as string[], fpShared),
        computeShared("device_hash", uniqDevs as string[], devShared),
      ]);

      const sessions = await Promise.all((rows || []).map(async (r: any) => {
        let ip: string | null = null;
        let ua: string | null = null;
        try { if (r.ip_encrypted) ip = await decryptAes(r.ip_encrypted); } catch { ip = r.ip_encrypted; }
        try { if (r.user_agent_encrypted) ua = await decryptAes(r.user_agent_encrypted); } catch { ua = r.user_agent_encrypted; }
        return {
          id: r.id, ip, user_agent: ua,
          first_seen_at: r.first_seen_at, last_seen_at: r.last_seen_at, seen_count: r.seen_count,
          visitor_uid: r.visitor_uid ?? null,
          fp_canvas_hash: r.fp_canvas_hash ?? null,
          fp_webgl_hash: r.fp_webgl_hash ?? null,
          fp_audio_hash: r.fp_audio_hash ?? null,
          fp_combined_hash: r.fp_combined_hash ?? null,
          device_hash: r.device_hash ?? null,
          shared_uid_count: r.visitor_uid ? (uidShared.get(r.visitor_uid) || 1) : 0,
          shared_fp_count:  r.fp_combined_hash ? (fpShared.get(r.fp_combined_hash) || 1) : 0,
          shared_device_count: r.device_hash ? (devShared.get(r.device_hash) || 1) : 0,
        };
      }));

      return new Response(
        JSON.stringify({ success: true, sessions }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Recherche transverse par empreinte appareil (UID cookie OU hash fingerprint).
    // Retourne la liste des "sujets" distincts (compte inscrit, utilisateur Telegram, visiteur anonyme)
    // qui ont partagé cette empreinte.
    if (action === "lookup_device") {
      const v_uid: string | null = typeof lookup_visitor_uid === "string" && lookup_visitor_uid.length > 0 ? lookup_visitor_uid : null;
      const v_fp:  string | null = typeof lookup_fp_combined_hash === "string" && lookup_fp_combined_hash.length > 0 ? lookup_fp_combined_hash : null;
      const v_dev: string | null = typeof lookup_device_hash === "string" && lookup_device_hash.length > 0 ? lookup_device_hash : null;
      if (!v_uid && !v_fp && !v_dev) {
        return new Response(JSON.stringify({ error: "Paramètres manquants" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      // Préférer device_hash > visitor_uid > fp_combined_hash (du plus précis au plus laxiste)
      const col = v_dev ? "device_hash" : v_uid ? "visitor_uid" : "fp_combined_hash";
      const val = (v_dev || v_uid || v_fp)!;
      const { data: fpRows, error } = await supabase
        .from("user_session_history")
        .select("subject_key, user_id, telegram_chat_id, last_seen_at, seen_count, ip_encrypted, user_agent_encrypted, visitor_uid, fp_combined_hash, device_hash")
        .eq(col, val)
        .order("last_seen_at", { ascending: false })
        .limit(1000);
      if (error) throw error;


      // Identifier les sujets distincts liés à cet appareil.
      // Une même ligne peut représenter à la fois un compte site ET un compte
      // Telegram lié : on conserve les deux identités pour que le compteur du
      // listing et la popup affichent exactement les mêmes comptes.
      const userIdsSet = new Set<string>();
      const chatIdsSet = new Set<number>();
      const subjectKeysSet = new Set<string>();
      for (const r of fpRows || []) {
        if (r.user_id) userIdsSet.add(r.user_id);
        if (r.telegram_chat_id) chatIdsSet.add(Number(r.telegram_chat_id));
        if (!r.user_id && !r.telegram_chat_id && r.subject_key) subjectKeysSet.add(String(r.subject_key));
      }

      // Récupérer TOUTES les sessions de ces sujets (pour englober les sessions sans fingerprint)
      const extraRows: any[] = [];
      const fetchPages = async (q: any) => {
        const PAGE = 1000;
        let from = 0;
        while (true) {
          const { data: page, error: e } = await q.range(from, from + PAGE - 1);
          if (e) throw e;
          if (!page || page.length === 0) break;
          extraRows.push(...page);
          if (page.length < PAGE) break;
          from += PAGE;
        }
      };
      if (userIdsSet.size) {
        await fetchPages(
          supabase.from("user_session_history")
            .select("subject_key, user_id, telegram_chat_id, last_seen_at, seen_count, ip_encrypted, user_agent_encrypted, visitor_uid, fp_combined_hash")
            .in("user_id", Array.from(userIdsSet))
            .order("last_seen_at", { ascending: false })
        );
      }
      if (chatIdsSet.size) {
        await fetchPages(
          supabase.from("user_session_history")
            .select("subject_key, user_id, telegram_chat_id, last_seen_at, seen_count, ip_encrypted, user_agent_encrypted, visitor_uid, fp_combined_hash")
            .in("telegram_chat_id", Array.from(chatIdsSet))
            .order("last_seen_at", { ascending: false })
        );
      }
      if (subjectKeysSet.size) {
        await fetchPages(
          supabase.from("user_session_history")
            .select("subject_key, user_id, telegram_chat_id, last_seen_at, seen_count, ip_encrypted, user_agent_encrypted, visitor_uid, fp_combined_hash")
            .in("subject_key", Array.from(subjectKeysSet))
            .order("last_seen_at", { ascending: false })
        );
      }

      // Fusion + dédoublonnage par (subject_key + ip + ua)
      const seenRowKey = new Set<string>();
      const rows: any[] = [];
      for (const r of [...(fpRows || []), ...extraRows]) {
        const k = `${r.subject_key}|${r.ip_encrypted || ""}|${r.user_agent_encrypted || ""}`;
        if (seenRowKey.has(k)) continue;
        seenRowKey.add(k);
        rows.push(r);
      }

      // Agréger par identité visible (site, Telegram, visiteur). Les visiteurs
      // restent renvoyés pour les onglets IP/Appareils, mais le frontend les
      // masque dans l'onglet Comptes.
      type SubjectAgg = {
        kind: "user" | "telegram" | "visitor" | "discord";
        user_id: string | null;
        telegram_chat_id: number | null;
        discord_id?: string | null;
        subject_key: string;
        last_seen_at: string;
        sessions: number;
        views: number;
        last_ip: string | null;
        last_ua: string | null;
      };
      const map = new Map<string, SubjectAgg>();
      const touchAgg = (key: string, patch: Omit<SubjectAgg, "sessions" | "views" | "last_ip" | "last_ua" | "last_seen_at">, r: any) => {
        const ex = map.get(key);
        if (!ex) {
          map.set(key, {
            ...patch,
            last_seen_at: r.last_seen_at,
            sessions: 1,
            views: r.seen_count || 1,
            last_ip: r.ip_encrypted,
            last_ua: r.user_agent_encrypted,
          });
          return;
        }
        ex.sessions += 1;
        ex.views += r.seen_count || 1;
        if (new Date(r.last_seen_at) > new Date(ex.last_seen_at)) {
          ex.last_seen_at = r.last_seen_at;
          ex.last_ip = r.ip_encrypted;
          ex.last_ua = r.user_agent_encrypted;
        }
      };
      for (const r of rows) {
        const subjectKey = String(r.subject_key || "");
        if (r.user_id) {
          touchAgg(`u:${r.user_id}`, { kind: "user", user_id: r.user_id, telegram_chat_id: null, subject_key: subjectKey }, r);
        }
        if (r.telegram_chat_id) {
          touchAgg(`t:${r.telegram_chat_id}`, { kind: "telegram", user_id: r.user_id ?? null, telegram_chat_id: Number(r.telegram_chat_id), subject_key: subjectKey }, r);
        }
        if (!r.user_id && !r.telegram_chat_id) {
          touchAgg(`s:${subjectKey}`, { kind: "visitor", user_id: null, telegram_chat_id: null, subject_key: subjectKey }, r);
        }
      }

      // Ajouter les comptes Discord liés aux comptes site trouvés pour que les
      // fingerprints affichés dans l'onglet Discord soient listés dans la même popup.
      const linkedUserAggs = Array.from(map.values()).filter((a) => a.kind === "user" && a.user_id);
      const discordLabels = new Map<string, { id: string; label: string; app_user_id: string }>();
      if (linkedUserAggs.length) {
        const { data: dcs } = await supabase
          .from("discord_verified_users")
          .select("discord_id, discord_username, discord_global_name, app_user_id")
          .in("app_user_id", linkedUserAggs.map((a) => a.user_id!));
        for (const d of dcs || []) {
          const appUid = (d as any).app_user_id as string | null;
          const did = (d as any).discord_id as string | null;
          if (!appUid || !did) continue;
          const base = map.get(`u:${appUid}`);
          if (!base) continue;
          const label = ((d as any).discord_global_name || (d as any).discord_username || `Discord ${did}`) as string;
          discordLabels.set(did, { id: did, label, app_user_id: appUid });
          map.set(`d:${did}`, { ...base, kind: "discord", discord_id: did, subject_key: `discord:${did}` });
        }
      }

      const aggs = Array.from(map.values());

      // Agréger IPs et User-Agents (déchiffrés) sur l'ensemble des sessions de cet appareil
      type IpAgg = { ip: string; sessions: number; views: number; last_seen_at: string };
      type UaAgg = { ua: string; label: string; sessions: number; views: number; last_seen_at: string };
      const ipMap = new Map<string, IpAgg>();
      const uaMap = new Map<string, UaAgg>();
      const decCache = new Map<string, string>();
      const decOnce = async (enc: string | null) => {
        if (!enc) return null;
        if (decCache.has(enc)) return decCache.get(enc)!;
        let plain = enc;
        try { plain = await decryptAes(enc); } catch {}
        decCache.set(enc, plain);
        return plain;
      };
      for (const r of rows || []) {
        const ip = await decOnce(r.ip_encrypted);
        const ua = await decOnce(r.user_agent_encrypted);
        const seen = r.seen_count || 1;
        const ts = r.last_seen_at;
        if (ip) {
          const ex = ipMap.get(ip);
          if (!ex) ipMap.set(ip, { ip, sessions: 1, views: seen, last_seen_at: ts });
          else {
            ex.sessions += 1; ex.views += seen;
            if (new Date(ts) > new Date(ex.last_seen_at)) ex.last_seen_at = ts;
          }
        }
        if (ua) {
          const ex = uaMap.get(ua);
          if (!ex) uaMap.set(ua, { ua, label: ua, sessions: 1, views: seen, last_seen_at: ts });
          else {
            ex.sessions += 1; ex.views += seen;
            if (new Date(ts) > new Date(ex.last_seen_at)) ex.last_seen_at = ts;
          }
        }
      }
      const ips = Array.from(ipMap.values()).sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime());
      const devices = Array.from(uaMap.values()).sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime());

      // Résoudre labels
      const userIds = aggs.filter((a) => a.user_id).map((a) => a.user_id!) as string[];
      const chatIds = aggs.filter((a) => a.telegram_chat_id).map((a) => Number(a.telegram_chat_id));
      const userLabels = new Map<string, string>();
      const tgLabels = new Map<number, string>();
      if (userIds.length) {
        const { data: us } = await supabase.from("app_users").select("id, username").in("id", userIds);
        (us || []).forEach((u: any) => userLabels.set(u.id, u.username || ""));
      }
      if (chatIds.length) {
        const { data: tgs } = await supabase
          .from("telegram_interactions")
          .select("chat_id, username, first_name")
          .in("chat_id", chatIds);
        for (const t of tgs || []) {
          let label = "";
          try { if (t.first_name) label = await decryptAes(t.first_name); } catch {}
          if (!label) { try { if (t.username) label = await decryptAes(t.username); } catch {} }
          tgLabels.set(Number(t.chat_id), label);
        }
      }

      const subjects = await Promise.all(aggs.map(async (a) => {
        const ip = await decOnce(a.last_ip);
        const ua = await decOnce(a.last_ua);
        let label = "";
        if (a.kind === "user" && a.user_id) label = userLabels.get(a.user_id) || "(compte sans pseudo)";
        else if (a.kind === "telegram" && a.telegram_chat_id) label = tgLabels.get(a.telegram_chat_id) || `Chat ${a.telegram_chat_id}`;
        else if (a.kind === "discord" && a.discord_id) label = discordLabels.get(a.discord_id)?.label || `Discord ${a.discord_id}`;
        else label = `Visiteur ${a.subject_key.replace(/^visitor:(fp:)?/, "").slice(0, 8)}`;
        return {
          kind: a.kind,
          user_id: a.user_id,
          telegram_chat_id: a.telegram_chat_id,
          discord_id: a.discord_id ?? null,
          subject_key: a.subject_key,
          display_label: label,
          last_seen_at: a.last_seen_at,
          sessions: a.sessions,
          views: a.views,
          last_ip: ip,
          last_user_agent: ua,
        };
      }));
      subjects.sort((x, y) => new Date(y.last_seen_at).getTime() - new Date(x.last_seen_at).getTime());

      return new Response(
        JSON.stringify({ success: true, subjects, ips, devices, lookup: { kind: v_dev ? "device" : v_uid ? "uid" : "fp", value: val } }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "list_visitors") {
      // Tous les visiteurs (anonymes + inscrits + telegram) — agrégés par subject_key
      const PAGE_SIZE = 1000;
      let rows: any[] = [];
      let from = 0;
      while (true) {
        const { data: page, error } = await supabase
          .from("user_session_history")
          .select("id, subject_key, ip_encrypted, user_agent_encrypted, first_seen_at, last_seen_at, seen_count, user_id, telegram_chat_id")
          .order("last_seen_at", { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        if (!page || page.length === 0) break;
        rows = rows.concat(page);
        if (page.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      // Aggregate per subject_key (one entry per visitor)
      const map = new Map<string, any>();
      for (const r of rows) {
        const existing = map.get(r.subject_key);
        if (!existing) {
          const sk = String(r.subject_key);
          const kind = sk.startsWith("user:") ? "user" : sk.startsWith("tg:") ? "telegram" : "anonymous";
          map.set(r.subject_key, {
            subject_key: r.subject_key,
            kind,
            visitor_id: sk.replace(/^(visitor:|user:|tg:)/, ""),
            user_id: r.user_id ?? null,
            telegram_chat_id: r.telegram_chat_id ?? null,
            last_seen_at: r.last_seen_at,
            first_seen_at: r.first_seen_at,
            total_sessions: 1,
            total_views: r.seen_count || 1,
            last_ip_encrypted: r.ip_encrypted,
            last_user_agent_encrypted: r.user_agent_encrypted,
          });
        } else {
          existing.total_sessions += 1;
          existing.total_views += r.seen_count || 1;
          if (new Date(r.first_seen_at) < new Date(existing.first_seen_at)) existing.first_seen_at = r.first_seen_at;
          if (!existing.user_id && r.user_id) existing.user_id = r.user_id;
          if (!existing.telegram_chat_id && r.telegram_chat_id) existing.telegram_chat_id = r.telegram_chat_id;
        }
      }

      const entries = Array.from(map.values());

      // Batch-load display labels
      const userIds = Array.from(new Set(entries.filter((e) => e.kind === "user" && e.user_id).map((e) => e.user_id)));
      const chatIds = Array.from(new Set(entries.filter((e) => e.kind === "telegram" && e.telegram_chat_id).map((e) => Number(e.telegram_chat_id))));
      const userLabels = new Map<string, string>();
      const tgLabels = new Map<number, string>();
      if (userIds.length > 0) {
        const { data: us } = await supabase.from("app_users").select("id, username").in("id", userIds);
        (us || []).forEach((u: any) => userLabels.set(u.id, u.username || ""));
      }
      if (chatIds.length > 0) {
        const { data: tgs } = await supabase
          .from("telegram_interactions")
          .select("chat_id, username, first_name")
          .in("chat_id", chatIds);
        for (const t of tgs || []) {
          let label = "";
          try { if (t.username) label = await decryptAes(t.username); } catch {}
          if (!label) { try { if (t.first_name) label = await decryptAes(t.first_name); } catch {} }
          tgLabels.set(Number(t.chat_id), label);
        }
      }

      const visitors = await Promise.all(entries.map(async (v) => {
        let ip: string | null = null;
        let ua: string | null = null;
        try { if (v.last_ip_encrypted) ip = await decryptAes(v.last_ip_encrypted); } catch { ip = v.last_ip_encrypted; }
        try { if (v.last_user_agent_encrypted) ua = await decryptAes(v.last_user_agent_encrypted); } catch { ua = v.last_user_agent_encrypted; }
        let display_label = "";
        if (v.kind === "user") display_label = userLabels.get(v.user_id) || "";
        else if (v.kind === "telegram") display_label = tgLabels.get(Number(v.telegram_chat_id)) || "";
        return {
          subject_key: v.subject_key,
          kind: v.kind,
          visitor_id: v.visitor_id,
          user_id: v.user_id,
          telegram_chat_id: v.telegram_chat_id,
          display_label,
          last_seen_at: v.last_seen_at,
          first_seen_at: v.first_seen_at,
          total_sessions: v.total_sessions,
          total_views: v.total_views,
          last_ip: ip,
          last_user_agent: ua,
        };
      }));

      visitors.sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime());

      return new Response(
        JSON.stringify({ success: true, visitors, totalCount: visitors.length }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }


    if (action === "list_banned_visitors") {
      const { data: bans, error } = await supabase
        .from("banned_visitors")
        .select("visitor_id, reason, ban_until, banned_at, last_ip_encrypted, last_user_agent_encrypted")
        .order("banned_at", { ascending: false });
      if (error) throw error;

      // Fetch most recent session per visitor for first/last seen + view count
      const visitorIds = (bans || []).map((b: any) => `visitor:${b.visitor_id}`);
      const sessionsMap = new Map<string, { first_seen_at: string; last_seen_at: string; total_views: number }>();
      if (visitorIds.length > 0) {
        const { data: sessions } = await supabase
          .from("user_session_history")
          .select("subject_key, first_seen_at, last_seen_at, seen_count")
          .in("subject_key", visitorIds);
        for (const s of sessions || []) {
          const ex = sessionsMap.get(s.subject_key);
          if (!ex) {
            sessionsMap.set(s.subject_key, { first_seen_at: s.first_seen_at, last_seen_at: s.last_seen_at, total_views: s.seen_count || 1 });
          } else {
            ex.total_views += s.seen_count || 1;
            if (new Date(s.first_seen_at) < new Date(ex.first_seen_at)) ex.first_seen_at = s.first_seen_at;
            if (new Date(s.last_seen_at) > new Date(ex.last_seen_at)) ex.last_seen_at = s.last_seen_at;
          }
        }
      }

      const visitors = await Promise.all((bans || []).map(async (b: any) => {
        let ip: string | null = null;
        let ua: string | null = null;
        try { if (b.last_ip_encrypted) ip = await decryptAes(b.last_ip_encrypted); } catch { ip = b.last_ip_encrypted; }
        try { if (b.last_user_agent_encrypted) ua = await decryptAes(b.last_user_agent_encrypted); } catch { ua = b.last_user_agent_encrypted; }
        const sess = sessionsMap.get(`visitor:${b.visitor_id}`);
        return {
          subject_key: `visitor:${b.visitor_id}`,
          visitor_id: b.visitor_id,
          ban_reason: b.reason,
          ban_until: b.ban_until,
          banned_at: b.banned_at,
          last_ip: ip,
          last_user_agent: ua,
          first_seen_at: sess?.first_seen_at ?? b.banned_at,
          last_seen_at: sess?.last_seen_at ?? b.banned_at,
          total_views: sess?.total_views ?? 0,
        };
      }));

      return new Response(
        JSON.stringify({ success: true, visitors, totalCount: visitors.length }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "ban_visitor") {
      if (!target_visitor_id || typeof target_visitor_id !== "string") {
        return new Response(JSON.stringify({ error: "visitor_id manquant" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      // Fetch latest encrypted IP/UA from sessions
      const { data: last } = await supabase
        .from("user_session_history")
        .select("ip_encrypted, user_agent_encrypted")
        .eq("subject_key", `visitor:${target_visitor_id}`)
        .order("last_seen_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { error } = await supabase.from("banned_visitors").upsert({
        visitor_id: target_visitor_id,
        reason: typeof ban_reason === "string" ? ban_reason : null,
        ban_until: ban_until || null,
        banned_at: new Date().toISOString(),
        banned_by: admin.id,
        last_ip_encrypted: last?.ip_encrypted ?? null,
        last_user_agent_encrypted: last?.user_agent_encrypted ?? null,
      }, { onConflict: "visitor_id" });
      if (error) throw error;

      // Propagation : bannir aussi les comptes inscrits / utilisateurs Telegram
      // qui partagent une même empreinte (ip_hash) que ce visiteur.
      const propagation = { users_banned: 0, telegrams_banned: 0 };
      try {
        const { data: visitorHashes } = await supabase
          .from("user_session_history")
          .select("ip_hash")
          .eq("subject_key", `visitor:${target_visitor_id}`);
        const ipHashes = Array.from(new Set((visitorHashes || []).map((r: any) => r.ip_hash).filter(Boolean)));

        if (ipHashes.length > 0) {
          const { data: linked } = await supabase
            .from("user_session_history")
            .select("user_id, telegram_chat_id")
            .in("ip_hash", ipHashes);

          const userIds = Array.from(new Set((linked || []).map((r: any) => r.user_id).filter(Boolean)));
          const chatIds = Array.from(new Set((linked || []).map((r: any) => r.telegram_chat_id).filter(Boolean)));

          if (userIds.length > 0) {
            // Exclure les Admin
            const { data: targets } = await supabase
              .from("app_users")
              .select("id, grade")
              .in("id", userIds);
            const safeIds = (targets || []).filter((u: any) => u.grade !== "Admin").map((u: any) => u.id);
            if (safeIds.length > 0) {
              await supabase
                .from("app_users")
                .update({
                  is_banned: true,
                  banned_at: new Date().toISOString(),
                  ban_until: ban_until || null,
                  ban_reason: typeof ban_reason === "string" && ban_reason.trim()
                    ? `${ban_reason.trim()} (lié visiteur ${target_visitor_id.slice(0, 8)})`
                    : `Banni via session visiteur ${target_visitor_id.slice(0, 8)}`,
                })
                .in("id", safeIds);
              await supabase.from("session_tokens").delete().in("user_id", safeIds);
              propagation.users_banned = safeIds.length;
            }
          }

          if (chatIds.length > 0) {
            // Délègue au handler admin-telegram pour bannir + purger + notifier
            const authHeader = req.headers.get("authorization") || "";
            const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/admin-telegram`;
            for (const chatId of chatIds) {
              try {
                await fetch(url, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Authorization": authHeader,
                    "apikey": Deno.env.get("SUPABASE_ANON_KEY") || "",
                  },
                  body: JSON.stringify({
                    action: "ban_telegram_user",
                    chat_id: chatId,
                    reason: typeof ban_reason === "string" && ban_reason.trim()
                      ? `${ban_reason.trim()} (lié visiteur ${target_visitor_id.slice(0, 8)})`
                      : `Banni via session visiteur ${target_visitor_id.slice(0, 8)}`,
                    duration_hours: ban_until
                      ? Math.max(1, Math.ceil((new Date(ban_until).getTime() - Date.now()) / 3600000))
                      : null,
                    session_token: session_token,
                  }),
                });
                propagation.telegrams_banned += 1;
              } catch (e) {
                console.error("ban_visitor → telegram propagation error:", e);
              }
            }
          }
        }
      } catch (e) {
        console.error("ban_visitor propagation error:", e);
      }

      return new Response(JSON.stringify({ success: true, propagation }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "unban_visitor") {
      if (!target_visitor_id || typeof target_visitor_id !== "string") {
        return new Response(JSON.stringify({ error: "visitor_id manquant" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { error } = await supabase.from("banned_visitors").delete().eq("visitor_id", target_visitor_id);
      if (error) throw error;

      // Propagation : débannir aussi les comptes inscrits / utilisateurs Telegram
      // qui partagent une même empreinte (ip_hash) que ce visiteur.
      const propagation = { users_unbanned: 0, telegrams_unbanned: 0 };
      try {
        const { data: visitorHashes } = await supabase
          .from("user_session_history")
          .select("ip_hash")
          .eq("subject_key", `visitor:${target_visitor_id}`);
        const ipHashes = Array.from(new Set((visitorHashes || []).map((r: any) => r.ip_hash).filter(Boolean)));

        if (ipHashes.length > 0) {
          const { data: linked } = await supabase
            .from("user_session_history")
            .select("user_id, telegram_chat_id")
            .in("ip_hash", ipHashes);

          const userIds = Array.from(new Set((linked || []).map((r: any) => r.user_id).filter(Boolean)));
          const chatIds = Array.from(new Set((linked || []).map((r: any) => r.telegram_chat_id).filter(Boolean)));

          if (userIds.length > 0) {
            const { data: upd } = await supabase
              .from("app_users")
              .update({ is_banned: false, banned_at: null, ban_until: null, ban_reason: null })
              .in("id", userIds)
              .select("id");
            propagation.users_unbanned = (upd || []).length;
          }

          if (chatIds.length > 0) {
            const authHeader = req.headers.get("authorization") || "";
            const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/admin-telegram`;
            for (const chatId of chatIds) {
              try {
                await fetch(url, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Authorization": authHeader,
                    "apikey": Deno.env.get("SUPABASE_ANON_KEY") || "",
                  },
                  body: JSON.stringify({
                    action: "unban_telegram_user",
                    chat_id: chatId,
                    session_token: session_token,
                  }),
                });
                propagation.telegrams_unbanned += 1;
              } catch (e) {
                console.error("unban_visitor → telegram propagation error:", e);
              }
            }
          }
        }
      } catch (e) {
        console.error("unban_visitor propagation error:", e);
      }

      return new Response(JSON.stringify({ success: true, propagation }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Nouveau : assignation multi-grades
    if (action === "update_grades") {
      if (!target_user_id || !Array.isArray(new_grades)) {
        return new Response(
          JSON.stringify({ error: "Paramètres manquants" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const cleaned = Array.from(
        new Set(
          (new_grades as unknown[])
            .filter((g): g is string => typeof g === "string" && g.trim().length > 0)
            .map((g) => g.trim())
        )
      );
      const finalGrades = cleaned.length > 0 ? cleaned : ["membre"];

      // Empêche la suppression du dernier Admin du système
      if (!finalGrades.includes("Admin")) {
        const { data: targetUser } = await supabase
          .from("app_users")
          .select("grade")
          .eq("id", target_user_id)
          .maybeSingle();
        if (targetUser?.grade === "Admin") {
          const { count: adminCount } = await supabase
            .from("app_users")
            .select("*", { count: "exact", head: true })
            .eq("grade", "Admin");
          if ((adminCount ?? 0) <= 1) {
            return new Response(
              JSON.stringify({ error: "Impossible de retirer le dernier administrateur" }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }
      }

      const { error } = await supabase
        .from("app_users")
        .update({ grades: finalGrades })
        .eq("id", target_user_id);

      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Compat ascendante : update_grade (mono-grade) — remplace toute la liste
    if (action === "update_grade") {
      if (!target_user_id || !new_grade) {
        return new Response(
          JSON.stringify({ error: "Paramètres manquants" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error } = await supabase
        .from("app_users")
        .update({ grades: [new_grade] })
        .eq("id", target_user_id);

      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "update_balance") {
      if (!target_user_id || new_balance === undefined || new_balance === null) {
        return new Response(
          JSON.stringify({ error: "Paramètres manquants" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error } = await supabase
        .from("app_users")
        .update({ balance_eur: Number(new_balance) })
        .eq("id", target_user_id);

      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "delete_user") {
      if (!target_user_id) {
        return new Response(
          JSON.stringify({ error: "Paramètres manquants" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error } = await supabase
        .from("app_users")
        .delete()
        .eq("id", target_user_id);

      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "ban_user") {
      if (!target_user_id) {
        return new Response(
          JSON.stringify({ error: "Paramètres manquants" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (target_user_id === admin.id) {
        return new Response(
          JSON.stringify({ error: "Impossible de se bannir soi-même" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const { data: targetUser } = await supabase
        .from("app_users")
        .select("grade")
        .eq("id", target_user_id)
        .maybeSingle();
      if (targetUser?.grade === "Admin") {
        return new Response(
          JSON.stringify({ error: "Impossible de bannir un administrateur" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error } = await supabase
        .from("app_users")
        .update({
          is_banned: true,
          banned_at: new Date().toISOString(),
          ban_until: ban_until || null,
          ban_reason: typeof ban_reason === "string" && ban_reason.trim() ? ban_reason.trim() : null,
        })
        .eq("id", target_user_id);
      if (error) throw error;

      // Déconnecte toutes les sessions actives de l'utilisateur banni
      await supabase.from("session_tokens").delete().eq("user_id", target_user_id);

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "unban_user") {
      if (!target_user_id) {
        return new Response(
          JSON.stringify({ error: "Paramètres manquants" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error } = await supabase
        .from("app_users")
        .update({ is_banned: false, banned_at: null, ban_until: null, ban_reason: null })
        .eq("id", target_user_id);

      if (error) throw error;

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: "Action inconnue" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Admin error:", error);
    return new Response(
      JSON.stringify({ error: "Erreur serveur" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
