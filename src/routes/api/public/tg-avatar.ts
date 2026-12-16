import { createFileRoute } from "@tanstack/react-router";

/**
 * Relais des photos de profil Telegram : aucune image n'est stockée dans le cloud.
 * Le token du bot reste côté serveur, jamais exposé au client.
 */
export const Route = createFileRoute("/api/public/tg-avatar")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const idRaw = url.searchParams.get("id") || "";
          const chatId = Number(idRaw);
          if (!Number.isFinite(chatId) || !/^\d{3,20}$/.test(idRaw)) {
            return new Response("Bad request", { status: 400 });
          }

          const m = await import("@/lib/telegram/tg-avatar.server");
          // Audit F11 : adresse signée par le serveur exigée (sinon même réponse qu'un inconnu).
          if (!m.isValidTgAvatarSignature(idRaw, url.searchParams.get("s") || "")) {
            return new Response("Not found", { status: 404 });
          }
          // Only relay photos of Telegram users already known to this shop.
          if (!(await m.isKnownTelegramChat(chatId))) return new Response("Not found", { status: 404 });
          const tokens = await m.getTelegramBotTokens();
          if (tokens.length === 0) return new Response("Not found", { status: 404 });
          const botToken = tokens[0];

          const ref = await m.resolveTelegramPhotoRef(chatId, botToken);
          if (!ref) return new Response("Not found", { status: 404 });

          const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(ref.fileId)}`);
          const fileData: any = await fileRes.json();
          const filePath = fileData?.result?.file_path;
          if (!filePath) return new Response("Not found", { status: 404 });

          const imgRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
          if (!imgRes.ok || !imgRes.body) return new Response("Not found", { status: 404 });

          const ext = String(filePath).split(".").pop()?.toLowerCase() || "jpg";
          const contentType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";

          return new Response(imgRes.body, {
            status: 200,
            headers: {
              "Content-Type": contentType,
              "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800",
              "X-Content-Type-Options": "nosniff",
            },
          });
        } catch {
          return new Response("Not found", { status: 404 });
        }
      },
    },
  },
});
