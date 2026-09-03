/**
 * Server functions du bloc AUTHENTIFICATION (TanStack Start).
 * Fichier volontairement "thin" : uniquement des déclarations createServerFn.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequestIP } from "@tanstack/react-start/server";

export const authGetProfile = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string }) => input)
  .handler(async ({ data }) => {
    const { getProfile } = await import("./auth.server");
    return getProfile(data.sessionToken);
  });

export const authLogin = createServerFn({ method: "POST" })
  .inputValidator((input: { username: string; password: string }) => input)
  .handler(async ({ data }) => {
    const { loginWithPassword } = await import("./auth.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? null;
    return loginWithPassword(data.username, data.password, ip);
  });

export const authLoginTelegram = createServerFn({ method: "POST" })
  .inputValidator((input: { tgInitData: string }) => input)
  .handler(async ({ data }) => {
    const { loginTelegram } = await import("./auth.server");
    return loginTelegram(data.tgInitData);
  });

export const authCheckTelegramLinked = createServerFn({ method: "POST" })
  .inputValidator((input: { tgInitData: string }) => input)
  .handler(async ({ data }) => {
    const { checkTelegramLinked } = await import("./auth.server");
    return checkTelegramLinked(data.tgInitData);
  });

export const authLinkTelegram = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string; tgInitData: string }) => input)
  .handler(async ({ data }) => {
    const { linkTelegram } = await import("./auth.server");
    return linkTelegram(data.sessionToken, data.tgInitData);
  });

export const authUnlinkTelegram = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string }) => input)
  .handler(async ({ data }) => {
    const { unlinkTelegram } = await import("./auth.server");
    return unlinkTelegram(data.sessionToken);
  });

export const authSavePreference = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string }) => input)
  .handler(async ({ data }) => {
    const { savePreference } = await import("./auth.server");
    return savePreference(data.sessionToken);
  });

export const authLogout = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string }) => input)
  .handler(async ({ data }) => {
    const { logout } = await import("./auth.server");
    return logout(data.sessionToken);
  });

export const authGenerateSeed = createServerFn({ method: "POST" }).handler(async () => {
  const { generateSeed } = await import("./auth.server");
  return generateSeed();
});

export const authRegister = createServerFn({ method: "POST" })
  .inputValidator((input: { username: string; password: string; seedPhrase: string; telegramId?: number | null }) => input)
  .handler(async ({ data }) => {
    const { register } = await import("./auth.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? null;
    return register({
      username: data.username,
      password: data.password,
      seedPhrase: data.seedPhrase,
      telegramId: data.telegramId ?? null,
      clientIp: ip,
    });
  });

export const authRecover = createServerFn({ method: "POST" })
  .inputValidator((input: { seedPhrase: string; newPassword: string; newUsername?: string; tgInitData?: string }) => input)
  .handler(async ({ data }) => {
    const { recover } = await import("./auth.server");
    return recover(data);
  });

export const authProvidersStatus = createServerFn({ method: "POST" }).handler(async () => {
  const { providersStatus } = await import("./auth.server");
  return providersStatus();
});
