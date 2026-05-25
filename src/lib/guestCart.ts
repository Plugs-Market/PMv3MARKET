import { supabase } from "@/integrations/supabase/client";
import type { CartItem } from "@/hooks/useCart";

const STORAGE_KEY = "plugs_market_guest_cart";
export const GUEST_CART_EVENT = "guest-cart-updated";

export function loadGuestCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveGuestCart(items: CartItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {}
  try {
    window.dispatchEvent(new Event(GUEST_CART_EVENT));
  } catch {}
}

export function clearGuestCart() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
  try {
    window.dispatchEvent(new Event(GUEST_CART_EVENT));
  } catch {}
}

let eligibleCategoriesPromise: Promise<Set<string>> | null = null;

export function getTelegramEligibleCategories(): Promise<Set<string>> {
  if (!eligibleCategoriesPromise) {
    eligibleCategoriesPromise = (async () => {
      try {
        const { data } = await supabase
          .from("telegram_contact_links" as any)
          .select("category_ids")
          .eq("is_active", true);
        const set = new Set<string>();
        (data || []).forEach((r: any) => {
          (r.category_ids || []).forEach((c: string) => set.add(c));
        });
        return set;
      } catch {
        return new Set<string>();
      }
    })();
  }
  return eligibleCategoriesPromise;
}

export function invalidateEligibleCategories() {
  eligibleCategoriesPromise = null;
}

export async function isMeetupGuestEligible(categoryIds: string[] | undefined | null): Promise<boolean> {
  if (!categoryIds || categoryIds.length === 0) return false;
  const set = await getTelegramEligibleCategories();
  if (set.size === 0) return false;
  return categoryIds.some((c) => set.has(c));
}
