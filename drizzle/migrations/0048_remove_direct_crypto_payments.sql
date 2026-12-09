-- Suppression des paiements directs Bitcoin, Ethereum, Litecoin et TON (portefeuilles,
-- factures, retraits) et des paiements crypto aux fournisseurs revendeurs.
-- Les moyens conservés sont v2 PAY (BTCPay), PayPal F&F et les coupons PCS.

-- Tâche planifiée d'expiration des anciennes factures crypto : n'est plus recréée.
CREATE OR REPLACE FUNCTION public.ensure_app_cron_jobs(_site_url text DEFAULT NULL::text, _functions_url text DEFAULT NULL::text, _anon_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_site text;
  v_fn text;
  v_key text;
  v_secret text;
  v_job record;
  v_name text;
  v_cmd text;
  v_scheduled jsonb := '[]'::jsonb;
  v_legacy text[] := ARRAY[
    'backup-run-hourly','auto-confirm-invoices-2min','expire-stale-pending-invoices',
    'purge-old-chat-media-daily','discord-announcements-tick','discord-automod-scan-1min',
    'discord-members-tick-1min','discord-stats-tick-10min'
  ];
  v_managed text[] := ARRAY[
    'app-backup-run','app-auto-confirm-invoices','app-lottery-draw','app-expire-stale-invoices',
    'app-purge-chat-media','app-discord-announcements-tick','app-discord-automod-scan',
    'app-discord-members-tick','app-discord-stats-tick','app-cleanup-technical-logs'
  ];
  v_jobs jsonb;
  v_item jsonb;
BEGIN
  UPDATE public.app_cron_config
     SET site_base_url = COALESCE(NULLIF(btrim(_site_url), ''), site_base_url),
         functions_base_url = COALESCE(NULLIF(btrim(_functions_url), ''), functions_base_url),
         anon_key = COALESCE(NULLIF(btrim(_anon_key), ''), anon_key)
   WHERE id = 1
  RETURNING site_base_url, functions_base_url, anon_key, cron_secret
       INTO v_site, v_fn, v_key, v_secret;

  IF v_secret IS NULL THEN
    INSERT INTO public.app_cron_config (id, site_base_url, functions_base_url, anon_key)
    VALUES (1, NULLIF(btrim(_site_url), ''), NULLIF(btrim(_functions_url), ''), NULLIF(btrim(_anon_key), ''))
    ON CONFLICT (id) DO NOTHING;
    SELECT site_base_url, functions_base_url, anon_key, cron_secret
      INTO v_site, v_fn, v_key, v_secret
      FROM public.app_cron_config WHERE id = 1;
  END IF;

  v_site := rtrim(COALESCE(v_site, ''), '/');
  v_fn := rtrim(COALESCE(v_fn, ''), '/');
  IF to_regclass('cron.job') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pg_cron_unavailable');
  END IF;

  FOR v_job IN SELECT jobid FROM cron.job WHERE jobname = ANY(v_legacy) OR jobname = ANY(v_managed)
  LOOP
    PERFORM cron.unschedule(v_job.jobid);
  END LOOP;


  PERFORM cron.schedule('app-cleanup-technical-logs','17 1 * * *',$q$
DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';
DELETE FROM net._http_response WHERE created < now() - interval '2 days';
$q$);
  v_scheduled := v_scheduled || jsonb_build_array('app-cleanup-technical-logs');

  IF v_site <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-backup-run','0 * * * *','backup'),
      jsonb_build_array('app-auto-confirm-invoices','*/2 * * * *','auto-confirm-invoices'),
      jsonb_build_array('app-lottery-draw','*/5 * * * *','lottery-draw')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(url := %L, headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(SELECT cron_secret FROM public.app_cron_config WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 50000);$q$,
        v_site || '/api/public/cron/' || (v_item->>2)
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  IF v_fn <> '' THEN
    v_jobs := jsonb_build_array(
      jsonb_build_array('app-purge-chat-media','0 4 * * *','purge-old-chat-media'),
      jsonb_build_array('app-discord-announcements-tick','* * * * *','discord-announcements-tick'),
      jsonb_build_array('app-discord-automod-scan','* * * * *','discord-automod-scan'),
      jsonb_build_array('app-discord-members-tick','*/5 * * * *','discord-members-tick'),
      jsonb_build_array('app-discord-stats-tick','*/10 * * * *','discord-stats-tick')
    );
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_jobs)
    LOOP
      v_name := v_item->>0;
      v_cmd := format(
        $q$SELECT net.http_post(url := %L, headers := jsonb_build_object('Content-Type','application/json','apikey',%L,'x-automation-secret',(SELECT token FROM public.automation_secrets WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 50000);$q$,
        v_fn || '/functions/v1/' || (v_item->>2), COALESCE(v_key, '')
      );
      PERFORM cron.schedule(v_name, v_item->>1, v_cmd);
      v_scheduled := v_scheduled || jsonb_build_array(v_name);
    END LOOP;
  END IF;

  UPDATE public.app_cron_config SET last_ensured_at = now() WHERE id = 1;
  RETURN jsonb_build_object('ok', true,'site_base_url',NULLIF(v_site,''),'functions_base_url',NULLIF(v_fn,''),'scheduled',v_scheduled);
END;
$function$;
--> statement-breakpoint
DO $$ BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job
     WHERE jobname IN ('app-expire-stale-invoices', 'expire-stale-pending-invoices')
        OR command ILIKE '%expire_stale_pending_invoices%';
  END IF;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS queue_reseller_payouts ON public.orders;
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.queue_reseller_payouts_on_delivery();
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.expire_stale_pending_invoices();
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.confirm_crypto_invoice(text, uuid, text, integer, numeric);
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.confirm_btc_invoice(uuid, text, integer, numeric);
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.confirm_ltc_invoice(uuid, text, integer, numeric);
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.confirm_eth_invoice(uuid, text, integer, numeric);
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.confirm_ton_invoice(uuid, text, integer, numeric);
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.credit_recharge_invoice(text, uuid);
--> statement-breakpoint
DROP TABLE IF EXISTS public.eth_invoices CASCADE;
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.guard_eth_invoice_confirmation();
--> statement-breakpoint
DROP TABLE IF EXISTS public.invoices CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.ltc_invoices CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.ton_invoices CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.eth_withdrawals CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.ton_withdrawals CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.bitcoin_wallet CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.ethereum_wallet CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.litecoin_wallet CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.ton_wallet CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.reseller_payouts CASCADE;
--> statement-breakpoint
ALTER TABLE IF EXISTS public.reseller_sources
  DROP COLUMN IF EXISTS payout_enabled,
  DROP COLUMN IF EXISTS payout_addresses,
  DROP COLUMN IF EXISTS payout_addresses_synced_at,
  DROP COLUMN IF EXISTS payout_max_eur;
--> statement-breakpoint
DELETE FROM public.payment_methods WHERE code IN ('btc', 'ltc', 'eth', 'ton');
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
