import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/tg-invite")({
  head: () =>
    privateMeta(
      "Invitation Telegram — PLUGS MARKET",
      "Lien d'invitation vers le canal Telegram de la boutique.",
    ),
  component: () => <ThemePage path="/tg-invite" />,
});
