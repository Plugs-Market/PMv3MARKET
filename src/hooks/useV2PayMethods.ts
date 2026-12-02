import { useEffect, useState } from "react";
import { getV2PayMethods } from "@/lib/btcpay/btcpay.functions";

/** Short description listing the BTCPay store's enabled methods, e.g. "BTC · Lightning · LTC". */
export const useV2PayHint = (active: boolean) => {
  const [hint, setHint] = useState("Paiement crypto sécurisé");
  useEffect(() => {
    if (!active) return;
    let off = false;
    getV2PayMethods().then((r) => { if (!off && r.methods.length) setHint(r.methods.join(" · ")); }).catch(() => {});
    return () => { off = true; };
  }, [active]);
  return hint;
};
