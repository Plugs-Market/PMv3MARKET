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

export const prepareReviewImageUploads = createServerFn({ method: "POST" })
  .validator(
    (input: { files: Array<{ type: string; size: number }>; sessionToken?: string | null; initData?: string | null }) =>
      input,
  )
  .handler(async ({ data }) => {
    const { prepareReviewUploads } = await import("./reviews-public.server");
    return prepareReviewUploads(data);
  });

export const createTelegramReview = createServerFn({ method: "POST" })
  .validator(
    (input: {
      productId: string;
      rating: number;
      comment: string;
      isAnonymous?: boolean;
      images?: string[];
      initData: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    const { addTelegramReview } = await import("./reviews-public.server");
    return addTelegramReview(data);
  });

export const adminFetchReviews = createServerFn({ method: "POST" })
  .validator((input: { sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { adminListReviews } = await import("./reviews-public.server");
    return adminListReviews(data.sessionToken);
  });

export const adminApproveReviewFn = createServerFn({ method: "POST" })
  .validator((input: { reviewId: string; sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { adminApproveReview } = await import("./reviews-public.server");
    return adminApproveReview(data);
  });

export const adminDeleteReviewFn = createServerFn({ method: "POST" })
  .validator((input: { reviewId: string; sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { adminDeleteReview } = await import("./reviews-public.server");
    return adminDeleteReview(data);
  });
