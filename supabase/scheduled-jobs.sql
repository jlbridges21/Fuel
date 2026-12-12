-- =============================================================================
-- Point & Eat scheduled jobs (run ONCE in the Supabase SQL Editor, AFTER deploying).
--
-- Uses Supabase's free pg_cron + pg_net extensions to call Point & Eat's secured
-- endpoints:
--   * every 5 minutes  → send due reminder notifications
--   * daily            → delete meal photos older than 90 days & cleanup
--
-- BEFORE RUNNING: replace the two placeholders below
--   YOUR_APP_URL      e.g. https://app.pointandeat.com   (no trailing slash)
--   YOUR_CRON_SECRET  the exact value of CRON_SECRET in Vercel
-- =============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove previous versions of these jobs if you re-run this file.
select cron.unschedule(jobid) from cron.job where jobname in ('fuel-notifications', 'fuel-cleanup');

select cron.schedule(
  'fuel-notifications',
  '*/5 * * * *',
  $$
  select net.http_get(
    url := 'YOUR_APP_URL/api/cron/notifications',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
    timeout_milliseconds := 30000
  );
  $$
);

select cron.schedule(
  'fuel-cleanup',
  '30 8 * * *',
  $$
  select net.http_get(
    url := 'YOUR_APP_URL/api/cron/cleanup',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
    timeout_milliseconds := 60000
  );
  $$
);

-- Check they're scheduled:
--   select jobname, schedule from cron.job;
-- See recent runs:
--   select * from cron.job_run_details order by start_time desc limit 10;
