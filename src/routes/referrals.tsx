import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/referrals")({
  head: () =>
    pageMeta(
      "Parrainages — PLUGS MARKET",
      "Invitez vos contacts, suivez vos filleuls et cumulez des récompenses grâce au programme de parrainage.",
    ),
  component: () => <ThemePage path="/referrals" />,
});
