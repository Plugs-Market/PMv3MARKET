export async function getAdminFunctionErrorMessage(
  data: unknown,
  error: unknown,
  fallback = "Action impossible",
): Promise<string | null> {
  const payload = data as { error?: unknown; message?: unknown } | null;
  const dataMessage = typeof payload?.error === "string"
    ? payload.error
    : typeof payload?.message === "string"
      ? payload.message
      : null;

  if (dataMessage) return normalizeAdminFunctionMessage(dataMessage);
  if (!error) return null;

  const err = error as {
    name?: string;
    message?: string;
    context?: Response;
  };

  if (err.context instanceof Response) {
    const status = err.context.status;
    let bodyMessage = "";
    try {
      const clone = err.context.clone();
      const text = await clone.text();
      if (text) {
        try {
          const parsed = JSON.parse(text);
          bodyMessage = parsed?.error || parsed?.message || text;
        } catch {
          bodyMessage = text;
        }
      }
    } catch {}

    if (status === 404) {
      return "Fonction serveur non déployée sur ce remix : relance la sync puis ouvre l'éditeur Lovable du remix pour forcer le redéploiement.";
    }
    if (status === 401 || status === 403) {
      return "Session admin invalide ou expirée : reconnecte-toi puis réessaie.";
    }
    if (bodyMessage) return normalizeAdminFunctionMessage(bodyMessage);
    if (status >= 500) {
      return "Fonction serveur indisponible : vérifie que les fonctions du remix sont bien redéployées et que AES_ENCRYPTION_KEY existe côté backend.";
    }
  }

  const name = err.name || "";
  const message = err.message || "";
  if (name.includes("FunctionsFetchError") || message.includes("Failed to fetch")) {
    return "Fonction serveur inaccessible : le remix n'a probablement pas encore redéployé ses edge functions.";
  }
  if (name.includes("FunctionsRelayError") || /not found|not deployed/i.test(message)) {
    return "Fonction serveur non déployée sur ce remix : force le redéploiement des edge functions.";
  }

  return message ? normalizeAdminFunctionMessage(message) : fallback;
}

function normalizeAdminFunctionMessage(message: string): string {
  if (/AES_ENCRYPTION_KEY|Cannot read properties of undefined.*slice/i.test(message)) {
    return "Configuration backend incomplète : AES_ENCRYPTION_KEY manque sur ce remix, les tokens ne peuvent pas être chiffrés.";
  }
  if (/Function not found|not deployed|404/i.test(message)) {
    return "Fonction serveur non déployée sur ce remix : relance la sync puis ouvre l'éditeur Lovable du remix pour forcer le redéploiement.";
  }
  return message;
}