-- PMv3 : suppression de la synchronisation avec PMv2 TOOLS (liste noire partagée).
-- Les bannissements propres à la boutique ne sont pas touchés. Idempotent.
DO $$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'pmv2_blacklist_sync' OR command ILIKE '%pmv2-blacklist-sync%';
  END IF;
END $$;
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.pmv2_blacklist_claim(integer);
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.pmv2_blacklist_release();
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.pmv2_blacklist_schedule(text, text);
--> statement-breakpoint
DROP FUNCTION IF EXISTS public.pmv2_blacklist_unschedule();
--> statement-breakpoint
DROP TABLE IF EXISTS public.pmv2_blacklist_sync_bans CASCADE;
--> statement-breakpoint
DROP TABLE IF EXISTS public.pmv2_blacklist_sync_state CASCADE;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
