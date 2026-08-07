import { createServerFn } from "@tanstack/react-start";
import { listAllReviews, listProductReviews } from "./reviews-public.server";

export const fetchAllReviews = createServerFn({ method: "POST" }).handler(() => listAllReviews());

export const fetchProductReviews = createServerFn({ method: "POST" })
  .validator((input: { productId: string; sessionToken?: string | null }) => input)
  .handler(({ data }) => listProductReviews(data.productId, data.sessionToken));
