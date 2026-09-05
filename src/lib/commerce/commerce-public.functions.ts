import { createServerFn } from "@tanstack/react-start";

export const fetchEnabledPaymentMethods = createServerFn({ method: "POST" }).handler(async () => {
  const { listEnabledPaymentMethods } = await import("./commerce-public.server");
  return listEnabledPaymentMethods();
});

/** Taux EUR des cryptos activées (BTC/ETH/LTC/TON), cache 5 min côté serveur. */
export const fetchCryptoEurRates = createServerFn({ method: "POST" }).handler(async () => {
  const { getEnabledCryptoEurRates } = await import("../wallet/crypto-rates.server");
  return getEnabledCryptoEurRates();
});

export const fetchPublicGifts = createServerFn({ method: "POST" }).handler(async () => {
  const { listPublicGifts } = await import("./commerce-public.server");
  return listPublicGifts();
});
