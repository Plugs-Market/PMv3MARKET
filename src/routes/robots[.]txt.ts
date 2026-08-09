import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { loadSeoSettings, buildRobotsTxt } = await import("@/lib/seo/seo.server");
        const settings = await loadSeoSettings();
        const origin = new URL(request.url).origin;
        const body = buildRobotsTxt(settings, origin);
        return new Response(body, {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=300",
            ...(settings.stealth_mode ? { "X-Robots-Tag": "noindex, nofollow" } : {}),
          },
        });
      },
    },
  },
});
