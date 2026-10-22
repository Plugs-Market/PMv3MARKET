import { createFileRoute } from "@tanstack/react-router";
import OAuthConsent from "@/pages/OAuthConsent";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/.lovable/oauth/consent")({
  head: (ctx) => ({
    ...pageMeta(ctx, "Autorisation de connexion", "Autorise une application à se connecter à ton compte {site}."),
    meta: [...pageMeta(ctx, "Autorisation de connexion", "Autorise une application à se connecter à ton compte {site}.").meta, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: OAuthConsent,
});
