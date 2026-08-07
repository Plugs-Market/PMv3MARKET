import { createServerFn } from "@tanstack/react-start";

export const adminUsersAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminUsers } = await import("./users-admin.server");
    return handleAdminUsers(data);
  });
