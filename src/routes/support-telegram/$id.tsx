import { createFileRoute } from "@tanstack/react-router";
import { pageMeta } from "@/lib/routeMeta";
import TelegramSupportChat from "@/components/TelegramSupportChat";

export const Route = createFileRoute("/support-telegram/$id")({
  head: (ctx) => ({
    ...pageMeta(ctx, "Conversation support", "Conversation Telegram assignée sur {site}."),
    meta: [...(pageMeta(ctx, "Conversation support", "Conversation Telegram assignée sur {site}.").meta || []), { name: "robots", content: "noindex" }],
  }),
  ssr: false,
  component: ChatRoute,
});

function ChatRoute() {
  const { id } = Route.useParams();
  return <TelegramSupportChat conversationId={id} />;
}
