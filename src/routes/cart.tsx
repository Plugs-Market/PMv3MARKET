import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/cart")({
  component: () => <ThemePage path="/cart" />,
});
