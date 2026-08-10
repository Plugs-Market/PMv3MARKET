import { createServerFn } from "@tanstack/react-start";

export const adminIpLookup = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string; ip: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { lookupIp } = await import("./ip-lookup.server");
    return lookupIp(data.sessionToken, data.ip);
  });
