import { createServerFn } from "@tanstack/react-start";

export const fetchTenorGifs = createServerFn({ method: "POST" })
  .inputValidator((input: { action?: string; q?: string; limit?: number }) => input ?? {})
  .handler(async ({ data }) => {
    const { searchTenor } = await import("./tenor.server");
    return searchTenor(data ?? {});
  });
