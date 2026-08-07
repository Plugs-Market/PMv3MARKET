/**
 * Lookup IP admin (portage de l'edge function `ip-lookup`).
 */
import { requireAdmin } from "@/lib/server/session.server";

export async function lookupIp(sessionToken: unknown, rawIp: unknown) {
  try {
    await requireAdmin(sessionToken);
  } catch {
    return { success: false, message: "Unauthorized" };
  }

  const ip = typeof rawIp === "string" ? rawIp.trim() : "";
  if (!ip || !/^[0-9a-fA-F:.]{3,45}$/.test(ip)) return { success: false, message: "IP invalide" };

  let data: any = null;
  try {
    const r = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,continent,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,asname,reverse,mobile,proxy,hosting,query`,
    );
    const j: any = await r.json();
    if (j.status === "success") {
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
        flag: {
          emoji: j.countryCode
            ? String.fromCodePoint(
                ...[...String(j.countryCode).toUpperCase()].map((c) => 0x1f1e6 - 65 + c.charCodeAt(0)),
              )
            : undefined,
        },
        connection: {
          isp: j.isp,
          org: j.org,
          asn: j.as ? parseInt(String(j.as).replace(/^AS/, "")) : undefined,
          domain: j.reverse,
        },
        timezone: { id: j.timezone },
        type: j.hosting ? "hosting" : j.proxy ? "proxy" : j.mobile ? "mobile" : "residential",
      };
    } else if (j.message) {
      return { success: false, message: j.message };
    }
  } catch {
    /* fallback */
  }

  if (!data) {
    const r = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`);
    data = await r.json();
  }
  return data;
}
