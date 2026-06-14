import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invokeWithRetry } from "@/lib/invokeWithRetry";
import { useAuth } from "@/hooks/useAuth";
import {
  GUEST_CART_EVENT,
  clearGuestCart,
  isMeetupGuestEligible,
  loadGuestCart,
  saveGuestCart,
} from "@/lib/guestCart";

export interface CartItem {
  id: string;
  product_id: string;
  variant_id: string | null;
  variant_label: string | null;
  quantity: number;
  price: number;
  product_name: string;
  product_image: string | null;
  product_type: string;
  selected_product_type: string | null;
  category_ids?: string[];
}

interface AddToCartParams {
  product_id: string;
  variant_id?: string;
  variant_label?: string;
  price: number;
  selected_product_type?: string;
  // Required for guest cart only
  product_name?: string;
  product_image?: string | null;
  product_type?: string;
  category_ids?: string[];
}

interface CartContextType {
  items: CartItem[];
  count: number;
  loading: boolean;
  isGuest: boolean;
  addToCart: (params: AddToCartParams) => Promise<{ success: boolean; error?: string; requiresLogin?: boolean }>;
  removeFromCart: (itemId: string) => Promise<void>;
  updateQuantity: (itemId: string, quantity: number) => Promise<void>;
  clearCart: () => Promise<void>;
  refreshCart: () => Promise<void>;
}

const CartContext = createContext<CartContextType>({} as CartContextType);

export function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [items, setItems] = useState<CartItem[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const isGuest = !user;
  const getToken = () => localStorage.getItem("plugs_market_token");
  const initialLoadDone = useRef(false);

  // ----- Guest cart sync (localStorage) -----
  const syncGuestCart = useCallback(() => {
    const list = loadGuestCart();
    setItems(list);
    setCount(list.length);
  }, []);

  useEffect(() => {
    if (user) return;
    syncGuestCart();
    const handler = () => syncGuestCart();
    window.addEventListener(GUEST_CART_EVENT, handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener(GUEST_CART_EVENT, handler);
      window.removeEventListener("storage", handler);
    };
  }, [user, syncGuestCart]);

  // ----- Authenticated cart -----
  const refreshCart = useCallback(async () => {
    if (!user) {
      syncGuestCart();
      return;
    }

    try {
      if (!initialLoadDone.current) setLoading(true);

      let data: any = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await invokeWithRetry("cart-api", {
          body: { action: "get_cart", token: getToken() },
        });
        if (!res.error && res.data?.success) {
          data = res.data;
          break;
        }
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }

      if (data?.success) {
        setItems(data.items || []);
        setCount((data.items || []).length);
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
      initialLoadDone.current = true;
    }
  }, [user, syncGuestCart]);

  // Load cart on auth change. When a user logs in we keep the guest cart
  // separate (the server cart is the source of truth). The guest cart stays
  // in localStorage so it can be reused if the user logs out again.
  useEffect(() => {
    if (user) {
      initialLoadDone.current = false;
      refreshCart();
    } else {
      syncGuestCart();
    }
  }, [user, refreshCart, syncGuestCart]);

  const addToCart = useCallback(
    async (params: AddToCartParams) => {
      // ===== Guest mode =====
      if (!user) {
        const incomingTypeGuest = params.selected_product_type;
        if (incomingTypeGuest !== "MEET-UP" && incomingTypeGuest !== "LIVRAISON") {
          return { success: false, requiresLogin: true, error: "Connexion requise pour ajouter ce produit" };
        }
        const eligible = await isMeetupGuestEligible(params.category_ids);
        if (!eligible) {
          return { success: false, requiresLogin: true, error: "Connexion requise pour ajouter ce produit" };
        }
        const current = loadGuestCart();
        const existing = current.find(
          (it) =>
            it.product_id === params.product_id &&
            (it.variant_id || null) === (params.variant_id || null) &&
            (it.selected_product_type || null) === (params.selected_product_type || null)
        );
        let next: CartItem[];
        if (existing) {
          next = current.map((it) =>
            it.id === existing.id ? { ...it, quantity: it.quantity + 1 } : it
          );
        } else {
          const newItem: CartItem = {
            id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            product_id: params.product_id,
            variant_id: params.variant_id || null,
            variant_label: params.variant_label || null,
            quantity: 1,
            price: params.price,
            product_name: params.product_name || "",
            product_image: params.product_image ?? null,
            product_type: params.product_type || "MEET-UP",
            selected_product_type: params.selected_product_type || "MEET-UP",
            category_ids: params.category_ids || [],
          };
          next = [...current, newItem];
        }
        saveGuestCart(next);
        return { success: true };
      }

      // ===== Authenticated mode =====
      const incoming = params.selected_product_type;
      const isIncomingMeetupLike = incoming === "MEET-UP" || incoming === "LIVRAISON";
      const isIncomingPostal = incoming === "ENVOIE POSTAL";
      if (isIncomingMeetupLike || isIncomingPostal) {
        const conflict = items.some((it) => {
          const eff = it.selected_product_type || (it.product_type || "").split(",").map((s) => s.trim())[0];
          if (isIncomingMeetupLike) return eff === "ENVOIE POSTAL";
          return eff === "MEET-UP" || eff === "LIVRAISON";
        });
        if (conflict) {
          return {
            success: false,
            error: isIncomingMeetupLike
              ? "Votre panier contient déjà des produits en envoi postal. Videz-le pour ajouter ce produit."
              : "Votre panier contient déjà des produits MEET-UP / LIVRAISON. Videz-le pour ajouter un envoi postal.",
          };
        }
      }

      setCount((c) => c + 1);

      const { data, error } = await invokeWithRetry("cart-api", {
        body: {
          action: "add_to_cart",
          token: getToken(),
          product_id: params.product_id,
          variant_id: params.variant_id,
          variant_label: params.variant_label,
          price: params.price,
          selected_product_type: params.selected_product_type,
        },
      });
      if (error || !data?.success) {
        setCount((c) => Math.max(0, c - 1));
        return { success: false, error: data?.error || "Erreur" };
      }
      setCount(data.cart_count || 0);
      refreshCart();
      return { success: true };
    },
    [refreshCart, items, user]
  );

  const removeFromCart = useCallback(
    async (itemId: string) => {
      if (!user) {
        const next = loadGuestCart().filter((i) => i.id !== itemId);
        saveGuestCart(next);
        return;
      }
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      setCount((c) => Math.max(0, c - 1));
      await invokeWithRetry("cart-api", {
        body: { action: "remove_from_cart", token: getToken(), item_id: itemId },
      });
      refreshCart();
    },
    [refreshCart, user]
  );

  const updateQuantity = useCallback(
    async (itemId: string, quantity: number) => {
      if (!user) {
        const next = loadGuestCart().map((i) =>
          i.id === itemId ? { ...i, quantity: Math.max(1, quantity) } : i
        );
        saveGuestCart(next);
        return;
      }
      setItems((prev) => prev.map((i) => i.id === itemId ? { ...i, quantity } : i));
      await invokeWithRetry("cart-api", {
        body: { action: "update_quantity", token: getToken(), item_id: itemId, quantity },
      });
      refreshCart();
    },
    [refreshCart, user]
  );

  const clearCart = useCallback(async () => {
    if (!user) {
      clearGuestCart();
      return;
    }
    setItems([]);
    setCount(0);
    await invokeWithRetry("cart-api", {
      body: { action: "clear_cart", token: getToken() },
    });
  }, [user]);

  return (
    <CartContext.Provider value={{ items, count, loading, isGuest, addToCart, removeFromCart, updateQuantity, clearCart, refreshCart }}>
      {children}
    </CartContext.Provider>
  );
}

export const useCart = () => useContext(CartContext);
