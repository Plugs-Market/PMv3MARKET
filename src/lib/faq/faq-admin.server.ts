import { invalidateCache } from "@/lib/server-cache.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";

const db = () => supabaseAdmin as any;

export async function listFaqItems() {
  const { data, error } = await db()
    .from("faq_items")
    .select("id, question, answer, sort_order")
    .order("sort_order");
  if (error) throw new Error(error.message);
  return { success: true as const, items: data ?? [] };
}

export async function addFaqItem(token: unknown, question: string, answer: string) {
  invalidateCache("site:faq");
  await requireAdmin(token);
  if (!question?.trim() || !answer?.trim()) throw new Error("Question et réponse requises");
  const { data: maxOrder } = await db()
    .from("faq_items")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await db().from("faq_items").insert({
    question: question.trim(),
    answer: answer.trim(),
    sort_order: (maxOrder?.sort_order ?? -1) + 1,
  });
  if (error) throw new Error(error.message);
  return { success: true as const };
}

export async function updateFaqItem(token: unknown, id: string, question?: string, answer?: string) {
  invalidateCache("site:faq");
  await requireAdmin(token);
  if (!id) throw new Error("ID manquant");
  const updates: Record<string, unknown> = {};
  if (question?.trim()) updates.question = question.trim();
  if (answer?.trim()) updates.answer = answer.trim();
  if (Object.keys(updates).length === 0) throw new Error("Rien à modifier");
  const { error } = await db().from("faq_items").update(updates).eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true as const };
}

export async function deleteFaqItem(token: unknown, id: string) {
  invalidateCache("site:faq");
  await requireAdmin(token);
  if (!id) throw new Error("ID manquant");
  const { error } = await db().from("faq_items").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return { success: true as const };
}

export async function reorderFaqItems(token: unknown, items: string[]) {
  invalidateCache("site:faq");
  await requireAdmin(token);
  if (!Array.isArray(items)) throw new Error("Items requis");
  for (let index = 0; index < items.length; index++) {
    await db().from("faq_items").update({ sort_order: index }).eq("id", items[index]);
  }
  return { success: true as const };
}
