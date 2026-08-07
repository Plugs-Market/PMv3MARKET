import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/chat/members")({
  component: () => <ThemePage path="/chat/members" />,
});
