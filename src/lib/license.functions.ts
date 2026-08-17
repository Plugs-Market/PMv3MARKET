import { createServerFn } from "@tanstack/react-start";
import { getRequestHost } from "@tanstack/react-start/server";

function currentHost(): string | undefined {
  try {
    return getRequestHost();
  } catch {
    return undefined;
  }
}

export const getLicense = createServerFn({ method: "GET" }).handler(async () => {
  const { fetchLicense, sendHeartbeat } = await import("./license.server");
  const lic = await fetchLicense();
  // Le domaine est détecté à l'exécution : chaque installation a le sien.
  const host = currentHost();
  // Version : personnalisable par secret d'environnement, sinon valeur par défaut.
  await sendHeartbeat(process.env["LICENSE_APP_VERSION"] ?? "1.0.0", host);

  return lic;
});

/**
 * Informations de licence destinées au panel admin (onglet « My Licence »).
 * Ne renvoie JAMAIS la valeur des secrets, uniquement leur présence.
 */
export const getLicenseInfo = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken?: string | null; refresh?: boolean }) => input ?? {})
  .handler(async ({ data }) => {
    const { requireAdmin } = await import("@/lib/server/session.server");
    await requireAdmin(data?.sessionToken);

    const { fetchLicense, invalidateLicenseCache } = await import("./license.server");
    if (data?.refresh) invalidateLicenseCache();

    const host = currentHost();
    const license = await fetchLicense();

    return {
      host: host ?? null,
      webhook_url: host ? `https://${host}/api/public/licence` : null,
      panel_url: (await import("./license.server")).licensePanelUrl(),
      app_version: process.env["LICENSE_APP_VERSION"] ?? "1.0.0",
      secrets: {
        LICENSE_API_KEY: Boolean(process.env["LICENSE_API_KEY"]),
        LICENSE_WEBHOOK_SECRET: Boolean(process.env["LICENSE_WEBHOOK_SECRET"]),
        LICENSE_APP_VERSION: Boolean(process.env["LICENSE_APP_VERSION"]),
      },
      license,
    };
  });
