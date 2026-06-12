CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'discord-automod-scan-1min';

SELECT cron.schedule(
  'discord-automod-scan-1min',
  '* * * * *',
  $$
  SELECT net.http_post(
    url:='https://fjnlealojdadgtldlzyy.supabase.co/functions/v1/discord-automod-scan',
    headers:='{"Content-Type":"application/json","apikey":"***REMOVED-OLD-ANON-KEY***"}'::jsonb,
    body:='{}'::jsonb
  );
  $$
);