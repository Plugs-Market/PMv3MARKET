import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";
import { faqQuery, socialLinksQuery } from "@/lib/publicQueries";

export const Route = createFileRoute("/infos")({
  head: (ctx) =>
    pageMeta(ctx,
      "Infos & FAQ",
      "Toutes les informations utiles : livraison, paiements, contact et réponses aux questions fréquentes.",
    ),
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(faqQuery()).catch(() => null),
      context.queryClient.ensureQueryData(socialLinksQuery()).catch(() => null),
    ]);
  },
  component: () => <ThemePage path="/infos" />,
});
