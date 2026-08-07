import { createServerFn } from "@tanstack/react-start";
import {
  listFaqItems,
  addFaqItem,
  updateFaqItem,
  deleteFaqItem,
  reorderFaqItems,
} from "./faq-admin.server";

export const fetchFaqItems = createServerFn({ method: "POST" }).handler(() => listFaqItems());

export const createFaqItem = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; question: string; answer: string }) => input)
  .handler(({ data }) => addFaqItem(data.sessionToken, data.question, data.answer));

export const editFaqItem = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; id: string; question?: string; answer?: string }) => input)
  .handler(({ data }) => updateFaqItem(data.sessionToken, data.id, data.question, data.answer));

export const removeFaqItem = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; id: string }) => input)
  .handler(({ data }) => deleteFaqItem(data.sessionToken, data.id));

export const reorderFaq = createServerFn({ method: "POST" })
  .validator((input: { sessionToken: string | null; items: string[] }) => input)
  .handler(({ data }) => reorderFaqItems(data.sessionToken, data.items));
