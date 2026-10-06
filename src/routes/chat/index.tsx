import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/chat/")({
  head: (ctx) =>
    pageMeta(ctx,
      "Chat communautaire",
      "Échangez avec la communauté {site} dans le salon de discussion en direct.",
    ),
  component: () => <ThemePage path="/chat" />,
});
