import { discordAdminAction } from "./discord-admin.functions";

type InvokeResult = { data: any; error: { message: string } | null };

/** Adaptateur compatible avec l'ancien `discordInvoke({ body })`. */
export async function discordInvoke(opts: { body: Record<string, any> }): Promise<InvokeResult> {
  try {
    return { data: await discordAdminAction({ data: opts.body }), error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}

import {
  discordChangelogAutopostAction,
  discordProductAutopostAction,
  discordProductAutopostVerifyAction,
  discordActivityConfigAction,
} from "./discord-admin.functions";

async function run(fn: (opts: { data: Record<string, any> }) => Promise<any>, body: Record<string, any>): Promise<InvokeResult> {
  try {
    return { data: await fn({ data: body }), error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
}

/** Adaptateur `discord-changelog-autopost`. */
export const discordChangelogAutopostInvoke = (opts: { body: Record<string, any> }) =>
  run(discordChangelogAutopostAction as any, opts.body);

/** Adaptateur `discord-product-autopost`. */
export const discordProductAutopostInvoke = (opts: { body: Record<string, any> }) =>
  run(discordProductAutopostAction as any, opts.body);

/** Adaptateur `discord-product-autopost-verify`. */
export const discordProductAutopostVerifyInvoke = (opts: { body: Record<string, any> }) =>
  run(discordProductAutopostVerifyAction as any, opts.body);

/** Adaptateur `discord-activity-config`. */
export const discordActivityConfigInvoke = async (): Promise<InvokeResult> => {
  try {
    return { data: await (discordActivityConfigAction as any)(), error: null };
  } catch (e: any) {
    return { data: null, error: { message: e?.message || "Erreur" } };
  }
};
