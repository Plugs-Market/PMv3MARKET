-- v2 PAY (kit 4.146.4) : moyens BTCPay désactivés depuis PMV3 KEY (libellés : BTC, LTC, Lightning,
-- Stripe, USDT…). Chaque facture créée impose checkout.paymentMethods sans eux ; le magasin BTCPay
-- lui-même n'est pas modifié (il peut servir à plusieurs boutiques).
ALTER TABLE public.btcpay_settings ADD COLUMN IF NOT EXISTS disabled_methods text[] NOT NULL DEFAULT '{}'::text[];
