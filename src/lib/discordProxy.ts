// Discord Activity network proxy shim.
//
// When the app runs inside a Discord Activity iframe, ALL external network
// requests are blocked by Discord's CSP/proxy unless they go through a URL
// Mapping configured in the Developer Portal under the form:
//     /<prefix>/*  ->  <external-host>
//
// We map:
//     /supabase/* -> <project-ref>.supabase.co
//     /supabase-storage/* -> <project-ref>.supabase.co  (alias, same host)
//
// At runtime, when the page is really running inside Discord, we patch
// window.fetch, WebSocket, XHR open and Image/Video src so any URL pointing
// to our Supabase host is rewritten to the same-origin proxied path.
//
// This MUST run before the Supabase client is imported (i.e. from main.tsx
// before importing App), because the client builds its base URL once.

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;

const DISCORD_HOST_RE = /(^|\.)discord(?:app)?\.com$/i;

function hasDiscordEmbedSignal(): boolean {
  try {
    if (document.referrer) {
      const ref = new URL(document.referrer);
      if (DISCORD_HOST_RE.test(ref.hostname)) return true;
    }
  } catch { /* noop */ }

  try {
    const origins = (window.location as any).ancestorOrigins;
    if (origins) {
      for (let i = 0; i < origins.length; i += 1) {
        const origin = String(origins[i] || "");
        const host = new URL(origin).hostname;
        if (DISCORD_HOST_RE.test(host)) return true;
      }
    }
  } catch { /* noop */ }

  try {
    return /Discord/i.test(navigator.userAgent || "");
  } catch {
    return false;
  }
}

function isLovablePreviewContext(params: URLSearchParams): boolean {
  const host = window.location.hostname;
  return (
    params.has("__lovable_token") ||
    host === "lovableproject.com" ||
    host.endsWith(".lovableproject.com") ||
    host === "lovableproject-dev.com" ||
    host.endsWith(".lovableproject-dev.com") ||
    host.startsWith("id-preview--") ||
    host.startsWith("preview--")
  );
}

export function isInDiscordActivity(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("frame_id")) return false;

    const hasDiscordParams = ["instance_id", "channel_id", "guild_id", "launch_id", "platform"].some((key) => params.has(key));
    const hasDiscordHost = hasDiscordEmbedSignal();

    // Lovable's mobile/preview webviews can also carry a frame_id. Treating
    // that as Discord forces /.proxy/supabase, which returns the app HTML in
    // preview and makes the header media disappear.
    if (isLovablePreviewContext(params)) return hasDiscordHost || hasDiscordParams;

    return true;
  } catch {
    return false;
  }
}

function rewriteUrl(input: string): string {
  if (!SUPABASE_URL) return input;
  try {
    const sb = new URL(SUPABASE_URL);
    // http(s)://<ref>.supabase.co/...
    if (input.startsWith("http://") || input.startsWith("https://")) {
      const u = new URL(input);
      if (u.host === sb.host) {
        return `${window.location.origin}/.proxy/supabase${u.pathname}${u.search}${u.hash}`;
      }
    }
    // wss://<ref>.supabase.co/...
    if (input.startsWith("ws://") || input.startsWith("wss://")) {
      const u = new URL(input);
      if (u.host === sb.host) {
        const wsScheme = window.location.protocol === "https:" ? "wss:" : "ws:";
        return `${wsScheme}//${window.location.host}/.proxy/supabase${u.pathname}${u.search}`;
      }
    }
  } catch { /* noop */ }
  return input;
}

/**
 * Public helper: rewrite a Supabase URL to its Discord proxy form when the
 * app runs inside a Discord Activity iframe; otherwise returns the URL
 * unchanged. Useful for places the shim cannot intercept automatically
 * (CSS background-image, inline <link rel="preload">, etc.).
 */
export function proxifyUrl(input: string | null | undefined): string | null | undefined {
  if (!input) return input;
  if (!isInDiscordActivity()) return input;
  return rewriteUrl(input);
}

export function installDiscordProxyShim() {
  if (!isInDiscordActivity()) return;
  if ((window as any).__discordProxyInstalled) return;
  (window as any).__discordProxyInstalled = true;

  // fetch
  const origFetch = window.fetch.bind(window);
  window.fetch = ((input: any, init?: any) => {
    try {
      if (typeof input === "string") {
        input = rewriteUrl(input);
      } else if (input instanceof URL) {
        input = rewriteUrl(input.toString());
      } else if (input && typeof input === "object" && "url" in input) {
        const req: Request = input;
        const newUrl = rewriteUrl(req.url);
        if (newUrl !== req.url) {
          input = new Request(newUrl, req);
        }
      }
    } catch {}
    return origFetch(input, init);
  }) as typeof fetch;

  // WebSocket (Supabase Realtime)
  const OrigWS = window.WebSocket;
  function PatchedWS(url: string | URL, protocols?: string | string[]) {
    const u = typeof url === "string" ? url : url.toString();
    return new OrigWS(rewriteUrl(u), protocols as any);
  }
  PatchedWS.prototype = OrigWS.prototype;
  (PatchedWS as any).CONNECTING = OrigWS.CONNECTING;
  (PatchedWS as any).OPEN = OrigWS.OPEN;
  (PatchedWS as any).CLOSING = OrigWS.CLOSING;
  (PatchedWS as any).CLOSED = OrigWS.CLOSED;
  (window as any).WebSocket = PatchedWS;

  // XHR
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: any[]
  ) {
    const rewritten = rewriteUrl(typeof url === "string" ? url : url.toString());
    return (origOpen as any).call(this, method, rewritten, ...rest);
  } as any;

  // <img>, <video>, <source> src — patch setter on HTMLMediaElement & HTMLImageElement
  const patchSrc = (proto: any) => {
    const desc = Object.getOwnPropertyDescriptor(proto, "src");
    if (!desc || !desc.set || !desc.get) return;
    Object.defineProperty(proto, "src", {
      configurable: true,
      enumerable: desc.enumerable,
      get() {
        return desc.get!.call(this);
      },
      set(v: string) {
        desc.set!.call(this, rewriteUrl(String(v)));
      },
    });
  };
  try { patchSrc(HTMLImageElement.prototype); } catch {}
  try { patchSrc(HTMLMediaElement.prototype); } catch {}
  try { patchSrc(HTMLSourceElement.prototype); } catch {}

  console.log("[DiscordProxy] shim installed (Supabase -> /.proxy/supabase)");
}
