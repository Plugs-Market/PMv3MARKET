/**
 * Paliers de parrainage (TanStack Start) : lecture publique + CRUD admin.
 * Reproduit exactement le comportement de l'edge function `admin-referral-tiers`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

export type ReferralTierRow = {
  id: string;
  label: string;
  min_referrals: number;
  icon: string;
  sort_order: number | null;
  points_reward: number | null;
};

export async function listReferralTiers(): Promise<ReferralTierRow[]> {
  const db = supabaseAdmin as any;
  const { data, error } = await db
    .from("referral_tiers")
    .select("id, label, min_referrals, icon, sort_order, points_reward")
    .order("sort_order");
  if (error) throw new Error(error.message);
  return (data ?? []) as ReferralTierRow[];
}

export async function createReferralTierRow(
  token: unknown,
  input: { label: string; min_referrals: number; icon: string; points_reward: number },
) {
  await requireAdmin(token);
  const label = String(input.label ?? "").trim();
  if (!label) throw new Error("Label requis");
  const db = supabaseAdmin as any;
  const { data: maxOrder } = await db
    .from("referral_tiers")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await db.from("referral_tiers").insert({
    label,
    min_referrals: Math.max(0, Number(input.min_referrals) || 0),
    icon: String(input.icon || "Trophy").trim(),
    points_reward: Math.max(0, Number(input.points_reward) || 0),
    sort_order: ((maxOrder as any)?.sort_order ?? -1) + 1,
  });
  if (error) throw new Error(error.message);
  return { success: true as const };
}

export async function updateReferralTierRow(
  token: unknown,
  input: { id: string; label?: string; min_referrals?: number; icon?: string; points_reward?: number },
) {
  await requireAdmin(token);
  if (!input.id) throw new Error("ID manquant");
  const updates: Record<string, unknown> = {};
  if (typeof input.label === "string" && input.label.trim()) updates.label = input.label.trim();
  if (input.min_referrals !== undefined) updates.min_referrals = Math.max(0, Number(input.min_referrals) || 0);
  if (typeof input.icon === "string" && input.icon.trim()) updates.icon = input.icon.trim();
  if (input.points_reward !== undefined) updates.points_reward = Math.max(0, Number(input.points_reward) || 0);
  if (Object.keys(updates).length === 0) throw new Error("Rien à modifier");
  const db = supabaseAdmin as any;
  const { error } = await db.from("referral_tiers").update(updates).eq("id", input.id);
  if (error) throw new Error(error.message);
  return { success: true as const };
}

export async function deleteReferralTierRow(token: unknown, id: string) {
  await requireAdmin(token);
  if (!id) throw new Error("ID manquant");
  const db = supabaseAdmin as any;
  const { error } = await db.from("referral_tiers").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true as const };
}

export async function reorderReferralTierRows(token: unknown, items: string[]) {
  await requireAdmin(token);
  if (!Array.isArray(items)) throw new Error("Items requis");
  const db = supabaseAdmin as any;
  for (let i = 0; i < items.length; i++) {
    await db.from("referral_tiers").update({ sort_order: i }).eq("id", items[i]);
  }
  return { success: true as const };
}
