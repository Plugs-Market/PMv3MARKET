import { createFileRoute } from "@tanstack/react-router";
import OAuthLogin from "@/pages/OAuthLogin";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/oauth/login")({
  head: () =>
    privateMeta(
      "Connexion — PLUGS MARKET",
      "Authentifiez-vous pour autoriser l'accès à votre compte.",
    ),
  component: OAuthLogin,
});
