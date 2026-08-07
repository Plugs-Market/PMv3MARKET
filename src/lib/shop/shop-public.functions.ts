import { createServerFn } from "@tanstack/react-start";

export const fetchPublicShopData = createServerFn({ method: "POST" }).handler(async () => {
  const { loadPublicShopData } = await import("./shop-public.server");
  return loadPublicShopData();
});
