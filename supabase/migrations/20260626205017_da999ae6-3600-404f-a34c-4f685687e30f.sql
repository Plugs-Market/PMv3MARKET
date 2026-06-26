
-- 1) Add paypal_ff to payment_methods catalog (disabled by default)
INSERT INTO public.payment_methods (code, label, is_enabled, sort_order)
VALUES ('paypal_ff', 'PayPal Friends & Family', false, 5)
ON CONFLICT (code) DO NOTHING;

-- 2) Settings table (single row)
CREATE TABLE IF NOT EXISTS public.paypal_ff_settings (
  id smallint PRIMARY KEY DEFAULT 1,
  paypal_email text,
  instructions text,
  is_active boolean NOT NULL DEFAULT false,
  min_amount numeric NOT NULL DEFAULT 5,
  max_amount numeric NOT NULL DEFAULT 10000,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT paypal_ff_settings_single_row CHECK (id = 1)
);

GRANT SELECT ON public.paypal_ff_settings TO authenticated;
GRANT ALL ON public.paypal_ff_settings TO service_role;

ALTER TABLE public.paypal_ff_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone authenticated can read paypal_ff settings"
ON public.paypal_ff_settings FOR SELECT TO authenticated USING (true);

INSERT INTO public.paypal_ff_settings (id, is_active) VALUES (1, false)
ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER trg_paypal_ff_settings_updated_at
BEFORE UPDATE ON public.paypal_ff_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3) Normalization helper
CREATE OR REPLACE FUNCTION public.normalize_paypal_ff_transaction_id(_transaction_id text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT upper(regexp_replace(coalesce(_transaction_id, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

-- 4) Global registry of consumed transaction IDs (replay protection forever)
CREATE TABLE IF NOT EXISTS public.paypal_ff_used_transaction_ids (
  normalized_transaction_id text PRIMARY KEY,
  original_transaction_id text NOT NULL,
  first_order_id uuid,
  first_user_id uuid,
  amount_eur numeric,
  source text NOT NULL DEFAULT 'unknown',
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.paypal_ff_used_transaction_ids TO service_role;
ALTER TABLE public.paypal_ff_used_transaction_ids ENABLE ROW LEVEL SECURITY;
-- No policies: only service_role accesses this table (via backend functions).

-- 5) Per-attempt log (visible by admins via backend functions)
CREATE TABLE IF NOT EXISTS public.paypal_ff_payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  user_id uuid NOT NULL,
  transaction_id text NOT NULL,
  normalized_transaction_id text NOT NULL,
  payer_email text,
  payer_name text,
  amount_eur numeric NOT NULL,
  status text NOT NULL DEFAULT 'approved', -- approved | rejected | duplicate | mismatch
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paypal_ff_attempts_user ON public.paypal_ff_payment_attempts(user_id);
CREATE INDEX IF NOT EXISTS idx_paypal_ff_attempts_order ON public.paypal_ff_payment_attempts(order_id);
CREATE INDEX IF NOT EXISTS idx_paypal_ff_attempts_norm ON public.paypal_ff_payment_attempts(normalized_transaction_id);

GRANT ALL ON public.paypal_ff_payment_attempts TO service_role;
ALTER TABLE public.paypal_ff_payment_attempts ENABLE ROW LEVEL SECURITY;
-- No policies: only service_role (admin-shop / cart-api / paypal-ff edge fns).

-- 6) Reservation function (atomic insert into registry)
CREATE OR REPLACE FUNCTION public.reserve_paypal_ff_transaction_id(
  _transaction_id text,
  _order_id uuid DEFAULT NULL,
  _user_id uuid DEFAULT NULL,
  _amount_eur numeric DEFAULT NULL,
  _source text DEFAULT 'unknown'
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
BEGIN
  v_norm := public.normalize_paypal_ff_transaction_id(_transaction_id);
  IF v_norm = '' OR length(v_norm) < 8 THEN
    RETURN false;
  END IF;

  INSERT INTO public.paypal_ff_used_transaction_ids
    (normalized_transaction_id, original_transaction_id, first_order_id, first_user_id, amount_eur, source)
  VALUES (v_norm, _transaction_id, _order_id, _user_id, _amount_eur, coalesce(_source, 'unknown'))
  ON CONFLICT (normalized_transaction_id) DO NOTHING;

  RETURN FOUND;
END;
$$;

-- 7) Lookup helper
CREATE OR REPLACE FUNCTION public.is_paypal_ff_transaction_id_used(
  _transaction_id text,
  _exclude_order_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  WITH tx AS (
    SELECT public.normalize_paypal_ff_transaction_id(_transaction_id) AS n
  )
  SELECT
    (SELECT n FROM tx) <> ''
    AND (
      EXISTS (
        SELECT 1 FROM public.paypal_ff_used_transaction_ids r, tx
        WHERE r.normalized_transaction_id = tx.n
          AND (_exclude_order_id IS NULL OR r.first_order_id IS DISTINCT FROM _exclude_order_id)
      )
      OR EXISTS (
        SELECT 1 FROM public.paypal_ff_payment_attempts a, tx
        WHERE a.normalized_transaction_id = tx.n
          AND a.status = 'approved'
          AND (_exclude_order_id IS NULL OR a.order_id IS DISTINCT FROM _exclude_order_id)
      )
    )
$$;

-- 8) Trigger on orders to hard-enforce uniqueness when a paypal_ff txid is stored
--    via order metadata. We store the txid in a dedicated column for traceability.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paypal_ff_transaction_id text,
  ADD COLUMN IF NOT EXISTS paypal_ff_payer_email text,
  ADD COLUMN IF NOT EXISTS paypal_ff_payer_name text,
  ADD COLUMN IF NOT EXISTS paypal_ff_verified_at timestamptz;

CREATE OR REPLACE FUNCTION public.enforce_unique_paypal_ff_txid_on_order()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
  v_reserved boolean;
BEGIN
  IF NEW.paypal_ff_transaction_id IS NULL OR btrim(NEW.paypal_ff_transaction_id) = '' THEN
    RETURN NEW;
  END IF;

  v_norm := public.normalize_paypal_ff_transaction_id(NEW.paypal_ff_transaction_id);
  IF length(v_norm) < 8 THEN
    RAISE EXCEPTION 'PAYPAL_FF_TRANSACTION_INVALID_FORMAT' USING ERRCODE = '22023';
  END IF;
  NEW.paypal_ff_transaction_id := v_norm;

  IF TG_OP = 'INSERT' OR NEW.paypal_ff_transaction_id IS DISTINCT FROM OLD.paypal_ff_transaction_id THEN
    v_reserved := public.reserve_paypal_ff_transaction_id(
      v_norm, NEW.id, NEW.user_id, NEW.total, 'orders_trigger'
    );
    IF NOT v_reserved THEN
      RAISE EXCEPTION 'PAYPAL_FF_TRANSACTION_ALREADY_USED' USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_unique_paypal_ff_txid_on_order ON public.orders;
CREATE TRIGGER trg_enforce_unique_paypal_ff_txid_on_order
BEFORE INSERT OR UPDATE OF paypal_ff_transaction_id ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_unique_paypal_ff_txid_on_order();
