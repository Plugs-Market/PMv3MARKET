import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/infos")({
  component: () => <ThemePage path="/infos" />,
});
