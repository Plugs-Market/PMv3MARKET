import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/chat/members")({
  head: (ctx) =>
    privateMeta(ctx,
      "Membres du chat",
      "Liste des membres présents dans le salon communautaire.",
    ),
  component: () => <ThemePage path="/chat/members" />,
});
