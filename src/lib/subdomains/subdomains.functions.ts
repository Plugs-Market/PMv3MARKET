import { createServerFn } from "@tanstack/react-start";

/** Administration des sous-domaines (panel admin). */
export const adminSubdomainsAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleAdminSubdomains } = await import("./subdomains.server");
    return handleAdminSubdomains(data);
  });

/** Configuration publique du sous-domaine par lequel le visiteur arrive. */
export const getCurrentSubdomain = createServerFn({ method: "GET" }).handler(async () => {
  const { getRequestHost } = await import("@tanstack/react-start/server");
  let host: string | null = null;
  try {
    host = getRequestHost({ xForwardedHost: true });
  } catch {
    host = null;
  }
  const { resolveSubdomain, bumpSubdomainVisit } = await import("./subdomains.server");
  const config = await resolveSubdomain(host);
  if (config) void bumpSubdomainVisit(config.slug);
  return { subdomain: config };
});
