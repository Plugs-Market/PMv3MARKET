import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/blog/c/$slug")({
  component: () => <ThemePage path="/blog/c/:slug" />,
});
