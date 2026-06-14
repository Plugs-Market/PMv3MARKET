import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function validateAdmin(supabase: ReturnType<typeof createClient>, token: string | null): Promise<boolean> {
  if (!token) return false;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return false;
  const { data: user } = await supabase
    .from("app_users")
    .select("grades")
    .eq("id", session.user_id)
    .maybeSingle();
  const grades: string[] = (user?.grades as string[]) || [];
  return grades.includes("Admin") || grades.includes("Demo Admin");
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ success: false, message: 'Method not allowed' }), {
      status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const body = await req.json().catch(() => ({}));
    const ip = typeof body?.ip === "string" ? body.ip.trim() : undefined;
    const sessionToken = typeof body?.session_token === "string" ? body.session_token : undefined;

    const isAdmin = await validateAdmin(supabase, sessionToken || null);
    if (!isAdmin) {
      return new Response(JSON.stringify({ success: false, message: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!ip || !/^[0-9a-fA-F:.]{3,45}$/.test(ip)) {
      return new Response(JSON.stringify({ success: false, message: 'IP invalide' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let data: any = null;
    try {
      const r = await fetch(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,continent,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,asname,reverse,mobile,proxy,hosting,query`);
      const j = await r.json();
      if (j.status === 'success') {
        data = {
          success: true,
          ip: j.query,
          continent: j.continent,
          country: j.country,
          country_code: j.countryCode,
          region: j.regionName,
          city: j.city,
          postal: j.zip,
          latitude: j.lat,
          longitude: j.lon,
          flag: { emoji: j.countryCode ? String.fromCodePoint(...[...j.countryCode.toUpperCase()].map(c => 0x1F1E6 - 65 + c.charCodeAt(0))) : undefined },
          connection: { isp: j.isp, org: j.org, asn: j.as ? parseInt(String(j.as).replace(/^AS/, '')) : undefined, domain: j.reverse },
          timezone: { id: j.timezone },
          type: j.hosting ? 'hosting' : j.proxy ? 'proxy' : j.mobile ? 'mobile' : 'residential',
        };
      } else if (j.message) {
        return new Response(JSON.stringify({ success: false, message: j.message }), {
          status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } catch (_) { /* fallback */ }

    if (!data) {
      const r = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`);
      data = await r.json();
    }

    return new Response(JSON.stringify(data), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, message: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
