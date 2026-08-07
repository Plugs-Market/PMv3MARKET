import { createServerFn } from "@tanstack/react-start";

export const fetchAllReviews = createServerFn({ method: "POST" }).handler(async () => {
  const { listAllReviews } = await import("./reviews-public.server");
  return listAllReviews();
});

export const fetchProductReviews = createServerFn({ method: "POST" })
  .validator((input: { productId: string; sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { listProductReviews } = await import("./reviews-public.server");
    return listProductReviews(data.productId, data.sessionToken);
  });
