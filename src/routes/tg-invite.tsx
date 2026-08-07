import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/tg-invite")({
  component: () => <ThemePage path="/tg-invite" />,
});
