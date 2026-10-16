import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";
import { allReviewsQuery } from "@/lib/publicQueries";

export const Route = createFileRoute("/avis")({
  head: (ctx) =>
    pageMeta(ctx,
      "Avis clients",
      "Les avis et notes laissés par nos clients sur les produits de la boutique.",
    ),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(allReviewsQuery()).catch(() => null);
  },
  component: () => <ThemePage path="/avis" />,
});
