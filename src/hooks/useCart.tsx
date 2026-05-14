import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invokeWithRetry } from "@/lib/invokeWithRetry";
import { useAuth } from "@/hooks/useAuth";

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

interface CartContextType {
  items: CartItem[];
  count: number;
  loading: boolean;
  addToCart: (params: {
    product_id: string;
    variant_id?: string;
    variant_label?: string;
    price: number;
    selected_product_type?: string;
  }) => Promise<{ success: boolean; error?: string }>;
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

  const getToken = () => localStorage.getItem("plugs_market_token");

  const initialLoadDone = useRef(false);

  const refreshCart = useCallback(async () => {
    if (!user) {
      setItems([]);
      setCount(0);
      initialLoadDone.current = false;
      return;
    }

    try {
      if (!initialLoadDone.current) setLoading(true);

      // Retry on transient 503 (edge runtime cold start / temporarily unavailable)
      let data: any = null;
      let lastError: any = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await invokeWithRetry("cart-api", {
          body: { action: "get_cart", token: getToken() },
        });
        if (!res.error && res.data?.success) {
          data = res.data;
          lastError = null;
          break;
        }
        lastError = res.error;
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
  }, [user]);

  // Load cart on login
  useEffect(() => {
    if (user) {
      refreshCart();
    } else {
      setItems([]);
      setCount(0);
    }
  }, [user, refreshCart]);

  const addToCart = useCallback(
    async (params: { product_id: string; variant_id?: string; variant_label?: string; price: number; selected_product_type?: string }) => {
      // Client-side mutual exclusion (server enforces it too)
      const incoming = params.selected_product_type;
      if (incoming === "MEET-UP" || incoming === "ENVOIE POSTAL") {
        const opposite = incoming === "MEET-UP" ? "ENVOIE POSTAL" : "MEET-UP";
        const conflict = items.some((it) => {
          const eff = it.selected_product_type || (it.product_type || "").split(",").map((s) => s.trim())[0];
          return eff === opposite;
        });
        if (conflict) {
          return {
            success: false,
            error: incoming === "MEET-UP"
              ? "Votre panier contient déjà des produits en envoi postal. Videz-le pour ajouter un MEET-UP."
              : "Votre panier contient déjà des produits MEET-UP. Videz-le pour ajouter un envoi postal.",
          };
        }
      }

      // Optimistic count update
      setCount((c) => c + 1);

      const { data, error } = await invokeWithRetry("cart-api", {
        body: { action: "add_to_cart", token: getToken(), ...params },
      });
      if (error || !data?.success) {
        setCount((c) => Math.max(0, c - 1)); // rollback
        return { success: false, error: data?.error || "Erreur" };
      }
      setCount(data.cart_count || 0);
      // Refresh full list in background (non-blocking)
      refreshCart();
      return { success: true };
    },
    [refreshCart, items]
  );

  const removeFromCart = useCallback(
    async (itemId: string) => {
      // Optimistic removal
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      setCount((c) => Math.max(0, c - 1));

      await invokeWithRetry("cart-api", {
        body: { action: "remove_from_cart", token: getToken(), item_id: itemId },
      });
      // Sync in background
      refreshCart();
    },
    [refreshCart]
  );

  const updateQuantity = useCallback(
    async (itemId: string, quantity: number) => {
      // Optimistic update
      setItems((prev) => prev.map((i) => i.id === itemId ? { ...i, quantity } : i));

      await invokeWithRetry("cart-api", {
        body: { action: "update_quantity", token: getToken(), item_id: itemId, quantity },
      });
      refreshCart();
    },
    [refreshCart]
  );

  const clearCart = useCallback(async () => {
    setItems([]);
    setCount(0);
    await invokeWithRetry("cart-api", {
      body: { action: "clear_cart", token: getToken() },
    });
  }, []);

  return (
    <CartContext.Provider value={{ items, count, loading, addToCart, removeFromCart, updateQuantity, clearCart, refreshCart }}>
      {children}
    </CartContext.Provider>
  );
}

export const useCart = () => useContext(CartContext);
