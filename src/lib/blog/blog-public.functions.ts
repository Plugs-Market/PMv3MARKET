import { createServerFn } from "@tanstack/react-start";
import {
  listBlogCategories,
  listBlogPosts,
  getBlogCategoryBySlug,
  getBlogPostBySlug,
  listBlogComments,
} from "./blog-public.server";

export const fetchBlogCategories = createServerFn({ method: "POST" }).handler(() => listBlogCategories());

export const fetchBlogPosts = createServerFn({ method: "POST" })
  .validator((input: { categoryId?: string | null; categoryIds?: string[] | null; limit?: number; offset?: number }) => input)
  .handler(({ data }) => listBlogPosts(data));

export const fetchBlogCategoryBySlug = createServerFn({ method: "POST" })
  .validator((input: { slug: string }) => input)
  .handler(({ data }) => getBlogCategoryBySlug(data.slug));

export const fetchBlogPostBySlug = createServerFn({ method: "POST" })
  .validator((input: { slug: string; visitorId?: string | null; sessionToken?: string | null }) => input)
  .handler(({ data }) => getBlogPostBySlug(data));

export const fetchBlogComments = createServerFn({ method: "POST" })
  .validator((input: { postId: string; sessionToken?: string | null }) => input)
  .handler(({ data }) => listBlogComments(data));
