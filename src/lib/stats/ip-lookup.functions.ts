import { createServerFn } from "@tanstack/react-start";

export const adminIpLookup = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string; ip: string }) => input)
  .handler(async ({ data }) => {
    const { lookupIp } = await import("./ip-lookup.server");
    return lookupIp(data.sessionToken, data.ip);
  });
