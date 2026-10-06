import { createFileRoute } from "@tanstack/react-router";
import { privateMeta } from "@/lib/routeMeta";
import TgVerifyPage from "@/pages/TgVerifyPage";

export const Route = createFileRoute("/tg-verify")({
  head: (ctx) => privateMeta(ctx, "Vérification anti-robot", "Confirme que tu n'es pas un robot pour accéder au bot."),
  ssr: false,
  component: TgVerifyPage,
});
