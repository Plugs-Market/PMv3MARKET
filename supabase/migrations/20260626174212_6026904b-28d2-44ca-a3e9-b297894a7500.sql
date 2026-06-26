
CREATE OR REPLACE FUNCTION public.expire_stale_pending_invoices()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cutoff timestamptz := now() - interval '2 hours';
  v_order_ids uuid[];
BEGIN
  -- BTC
  WITH upd AS (
    UPDATE public.invoices
       SET status = 'cancelled'
     WHERE status IN ('pending','detected')
       AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL)
    INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee'
     WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;

  -- LTC
  WITH upd AS (
    UPDATE public.ltc_invoices
       SET status = 'cancelled'
     WHERE status IN ('pending','detected')
       AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL)
    INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee'
     WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;

  -- ETH
  WITH upd AS (
    UPDATE public.eth_invoices
       SET status = 'cancelled'
     WHERE status IN ('pending','detected')
       AND created_at < v_cutoff
    RETURNING pending_order_id
  )
  SELECT array_agg(pending_order_id) FILTER (WHERE pending_order_id IS NOT NULL)
    INTO v_order_ids FROM upd;
  IF v_order_ids IS NOT NULL THEN
    UPDATE public.orders SET status='annulee'
     WHERE id = ANY(v_order_ids) AND status = 'en_attente';
  END IF;
END;
$$;

-- Unschedule previous job if exists
DO $$
DECLARE jid bigint;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'expire-stale-pending-invoices';
  IF jid IS NOT NULL THEN PERFORM cron.unschedule(jid); END IF;
END $$;

SELECT cron.schedule(
  'expire-stale-pending-invoices',
  '*/5 * * * *',
  $$SELECT public.expire_stale_pending_invoices();$$
);

-- Run once immediately to clean up existing stale invoices
SELECT public.expire_stale_pending_invoices();
