import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/p/$slug")({
  component: () => <ThemePage path="/p/:slug" />,
});
