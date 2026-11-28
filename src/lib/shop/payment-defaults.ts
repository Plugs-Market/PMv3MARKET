/** Empty payment catalog bootstrap only; never overrides configured methods. */
export const DEFAULT_PAYMENT_METHODS = [
  { code: "btc", label: "Bitcoin (BTC)", is_enabled: false, sort_order: 1 },
  { code: "ltc", label: "Litecoin (LTC)", is_enabled: false, sort_order: 2 },
  { code: "eth", label: "Ethereum (ETH)", is_enabled: false, sort_order: 3 },
  { code: "ton", label: "TON (Toncoin)", is_enabled: false, sort_order: 4 },
  { code: "pcs", label: "Coupon PCS", is_enabled: false, sort_order: 5 },
  { code: "paypal_ff", label: "PayPal Friends & Family", is_enabled: false, sort_order: 6 },
  { code: "btcpay", label: "BTCPay Server", is_enabled: false, sort_order: 7 },
];