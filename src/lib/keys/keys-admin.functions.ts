import { createServerFn } from "@tanstack/react-start";

export const keysAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleKeysAction } = await import("./keys-admin.server");
    return handleKeysAction((data ?? {}) as Record<string, any>);
  });
