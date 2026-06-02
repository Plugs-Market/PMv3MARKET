import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const url = new URL(req.url);
    const ip = url.searchParams.get('ip')?.trim();
    if (!ip || !/^[0-9a-fA-F:.]{3,45}$/.test(ip)) {
      return new Response(JSON.stringify({ success: false, message: 'IP invalide' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Try ip-api.com first (free, no key, server-side OK)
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
    } catch (_) { /* fallback below */ }

    // Fallback: ipwho.is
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
