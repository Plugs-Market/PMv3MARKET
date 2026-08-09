import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { loadSeoSettings, buildSitemapXml } = await import("@/lib/seo/seo.server");
        const settings = await loadSeoSettings();
        const origin = new URL(request.url).origin;
        const xml = await buildSitemapXml(settings, origin);
        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=600",
            ...(settings.stealth_mode ? { "X-Robots-Tag": "noindex, nofollow" } : {}),
          },
        });
      },
    },
  },
});
