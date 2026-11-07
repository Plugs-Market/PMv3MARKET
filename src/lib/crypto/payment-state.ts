export type PaymentStatus = "pending" | "detected" | "confirmed" | "expired";
export function nextPaymentStatus(previous: PaymentStatus, next: unknown): PaymentStatus {
  if (previous === "confirmed") return previous;
  return next === "pending" || next === "detected" || next === "confirmed" || next === "expired" ? next : previous;
}