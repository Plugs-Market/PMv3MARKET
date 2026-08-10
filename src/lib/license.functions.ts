import { createServerFn } from "@tanstack/react-start";
import { getRequestHost } from "@tanstack/react-start/server";

export const getLicense = createServerFn({ method: "GET" }).handler(async () => {
  const { fetchLicense, sendHeartbeat } = await import("./license.server");
  const lic = await fetchLicense();
  // Le domaine est détecté à l'exécution : chaque installation a le sien.
  let host: string | undefined;
  try {
    host = getRequestHost();
  } catch {
    host = undefined;
  }
  // Version : personnalisable par secret d'environnement, sinon valeur par défaut.
  await sendHeartbeat(process.env["LICENSE_APP_VERSION"] ?? "1.0.0", host);

  return lic;
});
