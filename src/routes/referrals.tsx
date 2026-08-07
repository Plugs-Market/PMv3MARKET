import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";

export const Route = createFileRoute("/referrals")({
  component: () => <ThemePage path="/referrals" />,
});
