import { createServerFn } from "@tanstack/react-start";

export const adminBitrefillAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminBitrefill } = await import("./bitrefill-admin.server");
    return handleAdminBitrefill(data);
  });

export const adminKinguinAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminKinguin } = await import("./kinguin-admin.server");
    return handleAdminKinguin(data);
  });

export const adminCbdeauAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleAdminCbdeau } = await import("./cbdeau-admin.server");
    return handleAdminCbdeau(data);
  });

export const adminRotateEncryptionAction = createServerFn({ method: "POST" })
  .inputValidator((input: Record<string, any>) => input)
  .handler(async ({ data }) => {
    const { handleRotateEncryption } = await import("@/lib/crypto/rotation.server");
    return handleRotateEncryption(data);
  });
