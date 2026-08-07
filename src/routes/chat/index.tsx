import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/chat/")({
  head: () =>
    pageMeta(
      "Chat communautaire — PLUGS MARKET",
      "Échangez avec la communauté PLUGS MARKET dans le salon de discussion en direct.",
    ),
  component: () => <ThemePage path="/chat" />,
});
