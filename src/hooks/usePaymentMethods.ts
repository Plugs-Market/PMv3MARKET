import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type PaymentMethodCode = "btc" | "ltc" | "eth" | "pcs" | "paypal_ff";

export const usePaymentMethods = () => {
  const [enabled, setEnabled] = useState<Set<PaymentMethodCode>>(
    new Set(["btc", "ltc", "eth", "pcs", "paypal_ff"])
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.functions.invoke("admin-shop", {
          body: { action: "get_enabled_payment_methods" },
        });
        if (cancelled) return;
        if (data?.success && Array.isArray(data.methods)) {
          setEnabled(new Set(data.methods.map((m: any) => m.code as PaymentMethodCode)));
        }
      } catch {
        // keep defaults on failure
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { enabled, loading, isEnabled: (c: PaymentMethodCode) => enabled.has(c) };
};
