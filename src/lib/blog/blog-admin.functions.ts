import { createServerFn } from "@tanstack/react-start";

export const adminBlogAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { handleAdminBlog } = await import("./blog-admin.server");
    return handleAdminBlog(data);
  });
