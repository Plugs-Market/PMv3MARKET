import { useEffect, useState } from "react";
import { fetchEnabledPaymentMethods } from "@/lib/commerce/commerce-public.functions";

export type PaymentMethodCode = "btc" | "ltc" | "eth" | "ton" | "pcs" | "paypal_ff" | "btcpay";

export const usePaymentMethods = () => {
  const [enabled, setEnabled] = useState<Set<PaymentMethodCode>>(
    new Set<PaymentMethodCode>()
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const methods = await fetchEnabledPaymentMethods();
        if (cancelled) return;
        if (Array.isArray(methods)) {
          setEnabled(new Set(methods.map((m) => m.code as PaymentMethodCode).filter((c) => !["btc", "ltc", "eth", "ton"].includes(c))));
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
