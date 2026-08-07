import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/discord-verify/$token")({
  component: () => <ThemePage path="/discord-verify/:token" />,
});
