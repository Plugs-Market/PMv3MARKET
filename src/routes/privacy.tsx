import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/privacy")({
  component: () => <ThemePage path="/privacy" />,
});
