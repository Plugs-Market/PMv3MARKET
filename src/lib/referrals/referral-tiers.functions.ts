import { createServerFn } from "@tanstack/react-start";

export const fetchReferralTiers = createServerFn({ method: "POST" }).handler(async () => {
  const { listReferralTiers } = await import("./referral-tiers.server");
  return listReferralTiers();
});

export const createReferralTier = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; label: string; min_referrals: number; icon: string; points_reward: number }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { createReferralTierRow } = await import("./referral-tiers.server");
    return createReferralTierRow(data.sessionToken, data);
  });

export const editReferralTier = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; id: string; label?: string; min_referrals?: number; icon?: string; points_reward?: number }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { updateReferralTierRow } = await import("./referral-tiers.server");
    return updateReferralTierRow(data.sessionToken, data);
  });

export const removeReferralTier = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; id: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { deleteReferralTierRow } = await import("./referral-tiers.server");
    return deleteReferralTierRow(data.sessionToken, data.id);
  });

export const reorderReferralTiers = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; items: string[] }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { reorderReferralTierRows } = await import("./referral-tiers.server");
    return reorderReferralTierRows(data.sessionToken, data.items);
  });
