import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/chat/members")({
  head: () =>
    privateMeta(
      "Membres du chat — PLUGS MARKET",
      "Liste des membres présents dans le salon communautaire.",
    ),
  component: () => <ThemePage path="/chat/members" />,
});
