-- 1) Wallet TON (singleton id = 1)
CREATE TABLE public.ton_wallet (
  id integer PRIMARY KEY DEFAULT 1,
  seed_encrypted text,
  private_key_encrypted text,
  public_key text,
  address text,
  next_derivation_index integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ton_wallet_singleton CHECK (id = 1)
);
GRANT ALL ON public.ton_wallet TO service_role;
ALTER TABLE public.ton_wallet ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_ton_wallet ON public.ton_wallet AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 2) Factures TON
CREATE TABLE public.ton_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  pending_order_id uuid,
  amount_eur numeric NOT NULL,
  ton_amount text NOT NULL DEFAULT '0',
  ton_address text NOT NULL,
  ton_eur_rate numeric NOT NULL DEFAULT 0,
  memo text NOT NULL UNIQUE,
  derivation_index integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  txid text,
  confirmations integer NOT NULL DEFAULT 0,
  confirmed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '60 minutes'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ton_invoices_user ON public.ton_invoices(user_id);
CREATE INDEX idx_ton_invoices_status ON public.ton_invoices(status, created_at DESC);
GRANT ALL ON public.ton_invoices TO service_role;
ALTER TABLE public.ton_invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_ton_invoices ON public.ton_invoices AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 3) Retraits TON
CREATE TABLE public.ton_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL,
  admin_username text NOT NULL,
  destination text NOT NULL,
  total_sent_ton text NOT NULL DEFAULT '0',
  tx_count integer NOT NULL DEFAULT 0,
  success_count integer NOT NULL DEFAULT 0,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.ton_withdrawals TO service_role;
ALTER TABLE public.ton_withdrawals ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_all_ton_withdrawals ON public.ton_withdrawals AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 4) Confirmation générique étendue à TON
CREATE OR REPLACE FUNCTION public.confirm_crypto_invoice(_table text, p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_status text;
  v_user_id uuid;
  v_order_id uuid;
  v_amount numeric;
  v_new_balance numeric;
BEGIN
  IF _table NOT IN ('invoices','ltc_invoices','eth_invoices','ton_invoices') THEN
    RETURN jsonb_build_object('result','invalid_table');
  END IF;

  EXECUTE format(
    'SELECT status, user_id, pending_order_id, amount_eur FROM public.%I WHERE id = $1 FOR UPDATE', _table
  ) INTO v_status, v_user_id, v_order_id, v_amount USING p_invoice_id;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('result','not_found');
  END IF;

  IF v_status = 'confirmed' THEN
    RETURN jsonb_build_object('result','already_confirmed','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',v_amount);
  END IF;

  EXECUTE format(
    'UPDATE public.%I SET status=''confirmed'', txid=$2, confirmations=$3, confirmed_at=now(), amount_eur=$4 WHERE id=$1', _table
  ) USING p_invoice_id, p_txid, p_confirmations, p_amount_eur;

  IF v_order_id IS NOT NULL THEN
    UPDATE public.orders SET status='payee'
      WHERE id = v_order_id AND status IN ('en_attente','annulee');
    RETURN jsonb_build_object('result','order_paid','user_id',v_user_id,'pending_order_id',v_order_id,'amount_eur',p_amount_eur);
  ELSE
    UPDATE public.app_users SET balance_eur = COALESCE(balance_eur,0) + p_amount_eur
      WHERE id = v_user_id
      RETURNING balance_eur INTO v_new_balance;
    RETURN jsonb_build_object('result','wallet_credited','user_id',v_user_id,'amount_eur',p_amount_eur,'new_balance',v_new_balance);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_ton_invoice(p_invoice_id uuid, p_txid text, p_confirmations integer, p_amount_eur numeric)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.confirm_crypto_invoice('ton_invoices', p_invoice_id, p_txid, p_confirmations, p_amount_eur)
$function$;

-- 5) Mode de paiement TON
INSERT INTO public.payment_methods (code, label, is_enabled, sort_order)
VALUES ('ton', 'TON (Toncoin)', false, 40)
ON CONFLICT (code) DO NOTHING;

-- 6) Trigger updated_at
CREATE TRIGGER update_ton_wallet_updated_at BEFORE UPDATE ON public.ton_wallet
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();