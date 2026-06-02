// Lightweight User-Agent parser → short device label
export interface UaInfo {
  browser: string;
  os: string;
  device: string;
  label: string;
}

export function parseUserAgent(ua: string | null | undefined): UaInfo | null {
  if (!ua) return null;
  const s = ua;

  // OS
  let os = "Inconnu";
  if (/Windows NT 10/i.test(s)) os = "Windows 10/11";
  else if (/Windows NT 6\.3/i.test(s)) os = "Windows 8.1";
  else if (/Windows NT 6\.1/i.test(s)) os = "Windows 7";
  else if (/Windows/i.test(s)) os = "Windows";
  else if (/iPhone OS (\d+[_\d]*)/i.test(s)) os = "iOS " + (s.match(/iPhone OS (\d+[_\d]*)/i)?.[1].replace(/_/g, ".") || "");
  else if (/iPad.*OS (\d+[_\d]*)/i.test(s)) os = "iPadOS " + (s.match(/OS (\d+[_\d]*)/i)?.[1].replace(/_/g, ".") || "");
  else if (/Mac OS X (\d+[._\d]*)/i.test(s)) os = "macOS " + (s.match(/Mac OS X (\d+[._\d]*)/i)?.[1].replace(/_/g, ".") || "");
  else if (/Android (\d+[.\d]*)/i.test(s)) os = "Android " + (s.match(/Android (\d+[.\d]*)/i)?.[1] || "");
  else if (/Linux/i.test(s)) os = "Linux";
  else if (/CrOS/i.test(s)) os = "ChromeOS";

  // Browser
  let browser = "Inconnu";
  if (/Edg\/(\d+)/i.test(s)) browser = "Edge " + s.match(/Edg\/(\d+)/i)![1];
  else if (/OPR\/(\d+)/i.test(s)) browser = "Opera " + s.match(/OPR\/(\d+)/i)![1];
  else if (/Firefox\/(\d+)/i.test(s)) browser = "Firefox " + s.match(/Firefox\/(\d+)/i)![1];
  else if (/SamsungBrowser\/(\d+)/i.test(s)) browser = "Samsung " + s.match(/SamsungBrowser\/(\d+)/i)![1];
  else if (/CriOS\/(\d+)/i.test(s)) browser = "Chrome " + s.match(/CriOS\/(\d+)/i)![1];
  else if (/Chrome\/(\d+)/i.test(s) && !/Edg|OPR/i.test(s)) browser = "Chrome " + s.match(/Chrome\/(\d+)/i)![1];
  else if (/FxiOS\/(\d+)/i.test(s)) browser = "Firefox " + s.match(/FxiOS\/(\d+)/i)![1];
  else if (/Version\/(\d+).*Safari/i.test(s)) browser = "Safari " + s.match(/Version\/(\d+)/i)![1];
  else if (/Telegram/i.test(s)) browser = "Telegram WebView";

  // Device
  let device = "Desktop";
  if (/iPhone/i.test(s)) device = "iPhone";
  else if (/iPad/i.test(s)) device = "iPad";
  else if (/Android/i.test(s) && /Mobile/i.test(s)) device = "Mobile Android";
  else if (/Android/i.test(s)) device = "Tablette Android";
  else if (/Mobile/i.test(s)) device = "Mobile";

  // Try to extract a phone model from Android UA: "; <model> Build/" or "; <model>)"
  if (/Android/i.test(s)) {
    const m = s.match(/;\s*([^;)]+?)\s+Build\//i) || s.match(/Android[^;]*;\s*[a-z-]+\s*;\s*([^;)]+)\)/i);
    if (m?.[1] && !/wv|Mobile/i.test(m[1])) device = m[1].trim();
  }

  const label = `${device} · ${browser} · ${os}`.replace(/\s+·\s+Inconnu/g, "").trim();
  return { browser, os, device, label };
}
