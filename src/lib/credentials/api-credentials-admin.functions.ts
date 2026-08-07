import { createServerFn } from "@tanstack/react-start";

export const adminApiCredentialsAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input ?? {})
  .handler(async ({ data }) => {
    const { handleApiCredentials } = await import("./api-credentials-admin.server");
    return handleApiCredentials((data ?? {}) as Record<string, any>);
  });
