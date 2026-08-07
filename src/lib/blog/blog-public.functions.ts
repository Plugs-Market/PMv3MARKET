import { createServerFn } from "@tanstack/react-start";

export const fetchBlogCategories = createServerFn({ method: "POST" }).handler(async () => {
  const { listBlogCategories } = await import("./blog-public.server");
  return listBlogCategories();
});

export const fetchBlogPosts = createServerFn({ method: "POST" })
  .inputValidator((input: { categoryId?: string | null; categoryIds?: string[] | null; limit?: number; offset?: number }) => input)
  .handler(async ({ data }) => {
    const { listBlogPosts } = await import("./blog-public.server");
    return listBlogPosts(data);
  });

export const fetchBlogCategoryBySlug = createServerFn({ method: "POST" })
  .inputValidator((input: { slug: string }) => input)
  .handler(async ({ data }) => {
    const { getBlogCategoryBySlug } = await import("./blog-public.server");
    return getBlogCategoryBySlug(data.slug);
  });

export const fetchBlogPostBySlug = createServerFn({ method: "POST" })
  .inputValidator((input: { slug: string; visitorId?: string | null; sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { getBlogPostBySlug } = await import("./blog-public.server");
    return getBlogPostBySlug(data);
  });

export const fetchBlogComments = createServerFn({ method: "POST" })
  .inputValidator((input: { postId: string; sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { listBlogComments } = await import("./blog-public.server");
    return listBlogComments(data);
  });

export const createBlogComment = createServerFn({ method: "POST" })
  .inputValidator((input: { postId: string; content: string; sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { addBlogComment } = await import("./blog-public.server");
    return addBlogComment(data);
  });

export const removeBlogComment = createServerFn({ method: "POST" })
  .inputValidator((input: { id: string; sessionToken?: string | null }) => input)
  .handler(async ({ data }) => {
    const { deleteBlogComment } = await import("./blog-public.server");
    return deleteBlogComment(data);
  });
