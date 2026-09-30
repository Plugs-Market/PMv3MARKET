import { createFileRoute } from "@tanstack/react-router";

const MAX_BODY_BYTES = 16 * 1024;

function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq) === name) return decodeURIComponent(part.slice(eq + 1));
  }
  return null;
}

export const Route = createFileRoute("/api/public/track-ip")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { trackIp, isUuidLike, VISITOR_COOKIE_NAME, VISITOR_COOKIE_MAX_AGE } = await import(
          "@/lib/server/track-ip.server"
        );

        let visitorUid = readCookie(request, VISITOR_COOKIE_NAME);
        let setCookie: string | null = null;
        if (!visitorUid || !isUuidLike(visitorUid)) {
          visitorUid = crypto.randomUUID();
          setCookie = `${VISITOR_COOKIE_NAME}=${encodeURIComponent(visitorUid)}; Path=/; Max-Age=${VISITOR_COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=None`;
        }

        const headers = new Headers({ "Content-Type": "application/json" });
        if (setCookie) headers.set("Set-Cookie", setCookie);

        let body: Record<string, any> = {};
        try {
          const raw = await request.text();
          if (raw.length <= MAX_BODY_BYTES) body = JSON.parse(raw);
        } catch {
          body = {};
        }

        const xff = request.headers.get("x-forwarded-for") || "";
        const rawIp =
          xff.split(",")[0]?.trim() ||
          request.headers.get("cf-connecting-ip") ||
          request.headers.get("x-real-ip") ||
          null;
        const { preferIpv4 } = await import("@/lib/prefer-ipv4");
        const ip = preferIpv4(rawIp, body["ipv4"]);

        try {
          const result = await trackIp({
            body,
            ip,
            userAgent: request.headers.get("user-agent") || "",
            visitorUid,
          });
          return new Response(JSON.stringify(result), { status: 200, headers });
        } catch {
          return new Response(JSON.stringify({ success: false, error: "internal", visitor_uid: visitorUid }), {
            status: 200,
            headers,
          });
        }
      },
    },
  },
});
