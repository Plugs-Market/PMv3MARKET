import { createFileRoute } from "@tanstack/react-router";

/**
 * Reçoit les requêtes multipart de l'admin Telegram (images de bienvenue,
 * médias d'annonces) — équivalent de la branche `multipart/form-data` de
 * l'ancienne edge function `admin-telegram`.
 */
export const Route = createFileRoute("/api/public/telegram-admin-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const json = (data: unknown, status = 200) =>
          new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
        try {
          const form = await request.formData();
          const str = (k: string) => {
            const v = form.get(k);
            return v === null ? null : String(v);
          };
          const parsed = (k: string) => {
            const v = form.get(k);
            return v ? JSON.parse(String(v)) : undefined;
          };
          const body: Record<string, unknown> = {
            action: str("action"),
            session_token: str("session_token"),
            message_text: str("message_text"),
            buttons: parsed("buttons"),
            image_file: form.get("image_file") instanceof File ? form.get("image_file") : null,
            subscription_image_file:
              form.get("subscription_image_file") instanceof File ? form.get("subscription_image_file") : null,
            media_files: form.getAll("media_files").filter((f) => f instanceof File),
            library_media: parsed("library_media"),
            bot_target: str("bot_target"),
            remove_image: str("remove_image") === "true",
            remove_subscription_image: str("remove_subscription_image") === "true",
          };
          for (const key of [
            "captcha_enabled",
            "captcha_message",
            "backup_captcha_enabled",
            "backup_welcome_enabled",
            "backup_subscription_enabled",
            "main_subscription_enabled",
            "subscription_miniapp_enabled",
            "subscription_enabled",
            "subscription_chat_id",
            "subscription_chat_title",
            "subscription_invite_text",
            "subscription_join_button",
            "subscription_verify_button",
            "subscription_failed_message",
            "subscription_success_message",
            "subscription_image_url",
            "subscription_targets",
            "subscription_require_all",
            "subscription_bot_targets",
            "subscription_buttons",
          ]) {
            body[key] = str(key);
          }

          const m = await import("@/lib/telegram-admin/telegram-admin.server");
          return json(await m.handleAdminTelegram(body));
        } catch (e) {
          return json({ error: (e as Error).message });
        }
      },
    },
  },
});
