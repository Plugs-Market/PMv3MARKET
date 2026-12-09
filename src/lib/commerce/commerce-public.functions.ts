import { createServerFn } from "@tanstack/react-start";

export const fetchEnabledPaymentMethods = createServerFn({ method: "POST" }).handler(async () => {
  const { listEnabledPaymentMethods } = await import("./commerce-public.server");
  return listEnabledPaymentMethods();
});

export const fetchPublicGifts = createServerFn({ method: "POST" }).handler(async () => {
  const { listPublicGifts } = await import("./commerce-public.server");
  return listPublicGifts();
});
