/** Empty payment catalog bootstrap only; never overrides configured methods. */
export const DEFAULT_PAYMENT_METHODS = [
  { code: "pcs", label: "Coupon PCS", is_enabled: false, sort_order: 5 },
  { code: "paypal_ff", label: "PayPal Friends & Family", is_enabled: false, sort_order: 6 },
  { code: "btcpay", label: "v2 PAY", is_enabled: false, sort_order: 7 },
];
