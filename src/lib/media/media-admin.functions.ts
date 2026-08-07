import { createServerFn } from "@tanstack/react-start";

export const adminMediaAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminMedia } = await import("./media-admin.server");
    return handleAdminMedia(data);
  });
