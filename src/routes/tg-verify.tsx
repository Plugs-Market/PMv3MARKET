import { createFileRoute } from "@tanstack/react-router";
import { privateMeta } from "@/lib/routeMeta";
import TgVerifyPage from "@/pages/TgVerifyPage";

export const Route = createFileRoute("/tg-verify")({
  head: () => privateMeta("Vérification anti-robot — PMv2 MARKET", "Confirme que tu n'es pas un robot pour accéder au bot."),
  ssr: false,
  component: TgVerifyPage,
});
