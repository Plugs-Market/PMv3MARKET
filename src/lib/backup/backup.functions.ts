import { createServerFn } from "@tanstack/react-start";

export const adminBackupAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleBackupAction } = await import("./backup.server");
    return handleBackupAction(data);
  });
