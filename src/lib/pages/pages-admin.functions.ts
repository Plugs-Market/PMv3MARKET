import { createServerFn } from "@tanstack/react-start";

export const adminPagesAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminPages } = await import("./pages-admin.server");
    return handleAdminPages(data);
  });
