import { useEffect, useState } from "react";
import { fetchEnabledPaymentMethods } from "@/lib/commerce/commerce-public.functions";

export type PaymentMethodCode = "btc" | "ltc" | "eth" | "ton" | "pcs" | "paypal_ff" | "btcpay";

export const usePaymentMethods = () => {
  const [enabled, setEnabled] = useState<Set<PaymentMethodCode>>(
    new Set(["btc", "ltc", "eth", "pcs", "paypal_ff"])
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const methods = await fetchEnabledPaymentMethods();
        if (cancelled) return;
        if (Array.isArray(methods)) {
          setEnabled(new Set(methods.map((m) => m.code as PaymentMethodCode)));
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
