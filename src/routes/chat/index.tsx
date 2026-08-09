import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/chat/")({
  head: () =>
    pageMeta(
      "Chat communautaire — PMv2 MARKET",
      "Échangez avec la communauté PMv2 MARKET dans le salon de discussion en direct.",
    ),
  component: () => <ThemePage path="/chat" />,
});
