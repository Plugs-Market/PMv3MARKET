/** Direct crypto methods retired in favour of v2 PAY (BTCPay Server). Kept in DB for history only. */
export const RETIRED_PAYMENT_METHODS = ["btc", "ltc", "eth", "ton"] as const;
export const isRetiredPaymentMethod = (code: unknown): boolean =>
  typeof code === "string" && (RETIRED_PAYMENT_METHODS as readonly string[]).includes(code);
export const V2PAY_LABEL = "v2 PAY";
