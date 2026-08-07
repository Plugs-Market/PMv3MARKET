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

export const createProductReview = createServerFn({ method: "POST" })
  .validator(
    (input: {
      productId: string;
      rating: number;
      comment: string;
      isAnonymous?: boolean;
      images?: string[];
      sessionToken?: string | null;
    }) => input,
  )
  .handler(async ({ data }) => {
    const { addProductReview } = await import("./reviews-public.server");
    return addProductReview(data);
  });

export const removeOwnReview = createServerFn({ method: "POST" })
  .validator((input: { reviewId: string; sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { deleteOwnReview } = await import("./reviews-public.server");
    return deleteOwnReview(data);
  });
