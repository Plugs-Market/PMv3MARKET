import { createServerFn } from "@tanstack/react-start";

export const adminWebsiteAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminWebsite } = await import("./website-admin.server");
    return handleAdminWebsite(data);
  });
