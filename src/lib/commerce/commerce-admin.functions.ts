import { createServerFn } from "@tanstack/react-start";

export const adminBitrefillAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminBitrefill } = await import("./bitrefill-admin.server");
    return handleAdminBitrefill(data);
  });

export const adminKinguinAction = createServerFn({ method: "POST" })
  .validator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminKinguin } = await import("./kinguin-admin.server");
    return handleAdminKinguin(data);
  });
