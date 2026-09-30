// Côté serveur : garde l'IPv4 déclarée par le navigateur quand la connexion arrive en IPv6.
function isPublicIpv4(v: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (m.slice(1).some((x) => Number(x) > 255)) return false;
  if (a === 10 || a === 127 || a === 0 || a >= 224) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 169 && b === 254) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  return true;
}

export function preferIpv4(connecting: string | null, reported: unknown): string | null {
  if (connecting && !connecting.includes(":")) return connecting;
  if (typeof reported === "string" && isPublicIpv4(reported.trim())) return reported.trim();
  return connecting;
}
