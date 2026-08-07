import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/product/$id")({
  component: () => <ThemePage path="/product/:id" />,
});
