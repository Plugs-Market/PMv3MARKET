import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/blog/p/$slug")({
  component: () => <ThemePage path="/blog/p/:slug" />,
});
