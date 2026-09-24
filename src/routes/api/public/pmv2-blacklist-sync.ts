import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";

function sameKey(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const Route = createFileRoute("/api/public/pmv2-blacklist-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expected = process.env["LICENSE_API_KEY"] ?? "";
        const given = request.headers.get("x-api-key") ?? "";
        if (!expected || !sameKey(given, expected)) return new Response("Unauthorized", { status: 401 });
        const { runBlacklistSync } = await import("@/lib/pmv2-blacklist-sync.server");
        const result = await runBlacklistSync();
        return Response.json(result);
      },
    },
  },
});
