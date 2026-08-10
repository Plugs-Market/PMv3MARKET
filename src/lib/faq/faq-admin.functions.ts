import { createServerFn } from "@tanstack/react-start";

export const fetchFaqItems = createServerFn({ method: "POST" }).handler(async () => {
  const { listFaqItems } = await import("./faq-admin.server");
  return listFaqItems();
});

export const createFaqItem = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; question: string; answer: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { addFaqItem } = await import("./faq-admin.server");
    return addFaqItem(data.sessionToken, data.question, data.answer);
  });

export const editFaqItem = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; id: string; question?: string; answer?: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { updateFaqItem } = await import("./faq-admin.server");
    return updateFaqItem(data.sessionToken, data.id, data.question, data.answer);
  });

export const removeFaqItem = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; id: string }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { deleteFaqItem } = await import("./faq-admin.server");
    return deleteFaqItem(data.sessionToken, data.id);
  });

export const reorderFaq = createServerFn({ method: "POST" })
  .inputValidator((input: { sessionToken: string | null; items: string[] }) => input)
  .handler(async ({ data }) => {
    await (await import("@/lib/license.server")).assertLicenseActive();
    const { reorderFaqItems } = await import("./faq-admin.server");
    return reorderFaqItems(data.sessionToken, data.items);
  });
