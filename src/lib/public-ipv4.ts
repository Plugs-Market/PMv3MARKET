// Récupère l'adresse IPv4 publique du visiteur (service joignable uniquement en IPv4).
const KEY = "pm_public_ipv4";
let inflight: Promise<string | null> | null = null;

export function getPublicIpv4(): Promise<string | null> {
  try {
    const c = sessionStorage.getItem(KEY);
    if (c) return Promise.resolve(c);
  } catch {}
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2500);
      const r = await fetch("https://api.ipify.org?format=json", { signal: ctrl.signal, cache: "no-store" });
      clearTimeout(t);
      const ip = String((await r.json())?.ip || "");
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return null;
      try { sessionStorage.setItem(KEY, ip); } catch {}
      return ip;
    } catch { return null; } finally { inflight = null; }
  })();
  return inflight;
}
