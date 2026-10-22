import { createFileRoute } from "@tanstack/react-router";
import { pageMeta } from "@/lib/routeMeta";
import TelegramSupportInbox from "@/components/TelegramSupportInbox";

export const Route = createFileRoute("/support-telegram/")({
  head: (ctx) => ({
    ...pageMeta(ctx, "Support Telegram", "Conversations Telegram qui te sont assignées sur {site}."),
    meta: [...(pageMeta(ctx, "Support Telegram", "Conversations Telegram qui te sont assignées sur {site}.").meta || []), { name: "robots", content: "noindex" }],
  }),
  ssr: false,
  component: TelegramSupportInbox,
});
