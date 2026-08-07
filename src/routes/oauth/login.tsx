import { createFileRoute } from "@tanstack/react-router";
import OAuthLogin from "@/pages/OAuthLogin";

export const Route = createFileRoute("/oauth/login")({
  component: OAuthLogin,
});
