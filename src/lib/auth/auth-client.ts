/**
 * Adaptateur client du bloc auth : conserve la signature historique
 * `invoke("auth-login", { body })` en routant vers les server functions TanStack.
 */
import {
  authGetProfile,
  authLogin,
  authLoginTelegram,
  authCheckTelegramLinked,
  authLinkTelegram,
  authUnlinkTelegram,
  authSavePreference,
  authLogout,
  authGenerateSeed,
  authRegister,
  authRecover,
  authProvidersStatus,
} from "./auth.functions";

type Body = Record<string, any>;
type Invoked = { data: any; error: { message: string } | null };

const ok = (data: any): Invoked => ({ data, error: null });
const fail = (e: unknown): Invoked => ({ data: { success: false, error: (e as Error).message }, error: null });

export async function invokeAuthLogin(opts: { body: Body }): Promise<Invoked> {
  const body = opts.body || {};
  try {
    switch (body.action) {
      case "get_profile":
        return ok(await authGetProfile({ data: { sessionToken: String(body.session_token || "") } }));
      case "login_telegram":
        return ok(await authLoginTelegram({ data: { tgInitData: String(body.tg_init_data || "") } }));
      case "link_telegram":
        return ok(
          await authLinkTelegram({
            data: { sessionToken: String(body.session_token || ""), tgInitData: String(body.tg_init_data || "") },
          }),
        );
      case "unlink_telegram":
        return ok(await authUnlinkTelegram({ data: { sessionToken: String(body.session_token || "") } }));
      case "save_preference":
        return ok(await authSavePreference({ data: { sessionToken: String(body.session_token || "") } }));
      default:
        return ok(
          await authLogin({ data: { username: String(body.username || ""), password: String(body.password || "") } }),
        );
    }
  } catch (e) {
    return fail(e);
  }
}

export async function invokeAuthRegister(opts: { body: Body }): Promise<Invoked> {
  const body = opts.body || {};
  try {
    if (body.action === "generate_seed") return ok(await authGenerateSeed());
    return ok(
      await authRegister({
        data: {
          username: String(body.username || ""),
          password: String(body.password || ""),
          seedPhrase: String(body.seed_phrase || ""),
          telegramId: typeof body.telegram_id === "number" ? body.telegram_id : null,
        },
      }),
    );
  } catch (e) {
    return fail(e);
  }
}

export async function invokeAuthRecover(opts: { body: Body }): Promise<Invoked> {
  const body = opts.body || {};
  try {
    return ok(
      await authRecover({
        data: {
          seedPhrase: String(body.seed_phrase || ""),
          newPassword: String(body.new_password || ""),
          newUsername: body.new_username ? String(body.new_username) : undefined,
          tgInitData: body.tg_init_data ? String(body.tg_init_data) : undefined,
        },
      }),
    );
  } catch (e) {
    return fail(e);
  }
}

export async function invokeAuthLogout(opts: { body: Body }): Promise<Invoked> {
  try {
    return ok(await authLogout({ data: { sessionToken: String(opts.body?.session_token || "") } }));
  } catch (e) {
    return fail(e);
  }
}

export async function invokeAuthProvidersStatus(): Promise<Invoked> {
  try {
    return ok(await authProvidersStatus());
  } catch (e) {
    return fail(e);
  }
}

export async function invokeAuthCheckTelegramLinked(opts: { body: Body }): Promise<Invoked> {
  const body = opts.body || {};
  try {
    return ok(await authCheckTelegramLinked({ data: { tgInitData: String(body.tg_init_data || "") } }));
  } catch (e) {
    return fail(e);
  }
}

/** Upload d'avatar (multipart) via la route API dédiée. */
export async function uploadAvatarFile(sessionToken: string, file: File): Promise<any> {
  const form = new FormData();
  form.append("session_token", sessionToken || "");
  form.append("avatar", file, file.name);
  const res = await fetch("/api/public/auth-avatar", { method: "POST", body: form });
  return res.json();
}
