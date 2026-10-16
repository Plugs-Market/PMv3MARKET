import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { fetchActiveNavMenu } from "@/lib/pages/pages-public.functions";
import { normalizeNavItems, DEFAULT_NAV_ITEMS, type NavItem } from "@/lib/navIcons";

const CACHE_KEY = "pm_nav_menu_items";
let memory: NavItem[] | null = null;
let fetched = false;
const listeners = new Set<(i: NavItem[]) => void>();

function publish(next: NavItem[]) {
  if (!next.length) return;
  if (memory && JSON.stringify(memory) === JSON.stringify(next)) return;
  memory = next;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  listeners.forEach((l) => l(next));
}

/** Menu admin par défaut : données serveur > mémoire > secours par défaut. */
export function useNavMenuItems(): NavItem[] {
  const rootItems = useRouterState({
    select: (s) => {
      const m = s.matches.find((x) => x.routeId === "__root__");
      return ((m?.loaderData as any)?.navMenu?.items ?? null) as unknown;
    },
  });
  const [items, setItems] = useState<NavItem[]>(() => {
    if (memory) return memory;
    const fromServer = rootItems ? normalizeNavItems(rootItems as any) : [];
    if (fromServer.length) { memory = fromServer; return fromServer; }
    return DEFAULT_NAV_ITEMS;
  });

  useEffect(() => {
    listeners.add(setItems);
    if (!memory) {
      try {
        const c = localStorage.getItem(CACHE_KEY);
        if (c) publish(normalizeNavItems(JSON.parse(c)));
      } catch { /* ignore */ }
    } else if (memory !== items) setItems(memory);
    if (!fetched) {
      fetched = true;
      fetchActiveNavMenu()
        .then((d) => { if (d?.success && d.menu) publish(normalizeNavItems(d.menu.items as any)); })
        .catch(() => { fetched = false; });
    }
    return () => { listeners.delete(setItems); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return items;
}
