/**
 * Splits blog content so that a line containing only a YouTube link becomes
 * a video segment. Only the 11-char video id is kept (validated), so no
 * user-controlled HTML or URL reaches the iframe.
 */
export type BlogSegment = { type: "text"; text: string } | { type: "youtube"; id: string };

const ID = /^[A-Za-z0-9_-]{11}$/;

export function youtubeIdFromUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^(www\.|m\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = u.pathname.match(/^\/(embed|shorts|live)\/([^/]+)/);
      id = m?.[2] ?? null;
    }
  }
  return id && ID.test(id) ? id : null;
}

export function splitBlogContent(content: string): BlogSegment[] {
  const out: BlogSegment[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) out.push({ type: "text", text: buf.join("\n") });
    buf = [];
  };
  for (const line of (content ?? "").split("\n")) {
    const id = /^\s*https?:\/\/\S+\s*$/.test(line) ? youtubeIdFromUrl(line) : null;
    if (id) { flush(); out.push({ type: "youtube", id }); }
    else buf.push(line);
  }
  flush();
  return out;
}
