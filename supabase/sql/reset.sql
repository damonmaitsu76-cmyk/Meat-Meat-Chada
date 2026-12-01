-- =====================================================================
-- MEAT ME AT CHADA - reset
--
-- DELETES every app table, view, function, trigger, scheduled job and ALL THEIR DATA
-- (reservations, requests, sessions, dishes, tables, settings, activity log, staff profiles).
-- Then run schema.sql and seed.sql to start again.
--
-- Use it:
--   * once, to move a database built from the old files 01_schema.sql ... 14_hardening.sql to
--     the new schema.sql (the old files are gone; schema.sql is not an upgrade script);
--   * any time you want an empty database for testing.
--
-- What it keeps: Supabase Auth logins (auth.users) and the Edge Function. seed.sql links every
-- @chada.app login to a profile again, but only admin@, owner@ and manager@ come back as managers:
-- everyone else comes back as staff. Promote the others again afterwards (see the end of seed.sql). Printed QR codes stop working, because tables get new codes.
-- Download anything you want to keep (Reports > Export CSV) BEFORE running this.
-- =====================================================================

-- 1) Scheduled jobs (they would call functions that no longer exist)
do $$
declare
  j text;
begin
  foreach j in array array['release-late-reservations', 'release-finished-tables',
                           'purge-old-contacts'] loop
    begin
      perform cron.unschedule(j);
    exception when others then
      null; -- pg_cron missing, or the job was never scheduled
    end;
  end loop;
end $$;

-- 2) Tables. CASCADE also removes their triggers, policies, indexes, the view tables_now and
--    their place in the realtime publication.
drop view if exists public.tables_now cascade;
drop table if exists
  public.request_items,
  public.refill_requests,
  public.dining_sessions,
  public.reservations,
  public.menu_items,
  public.menu_categories,
  public.table_presence,
  public.blocked_devices,
  public.restaurant_tables,
  public.activity_logs,
  public.settings,
  public.users
  cascade;
drop sequence if exists public.request_number_seq;

-- 3) Functions, every version of each (old and new names alike)
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (array[
        -- vocabulary and helpers
        'request_is_open', 'reservation_is_open', 'local_now', 'current_user_role', 'assert_role',
        'get_setting', 'setting_int', 'slot_minutes', 'grace_minutes', 'auto_release_minutes',
        'contact_hint', 'log_activity', 'gen_reservation_code', 'has_seated_party',
        'seated_session', 'tables_free_at',
        -- triggers
        'guard_reservation_transition', 'guard_request_transition', 'guard_session_transition',
        'set_updated_at', 'log_row_change', 'guard_table_change', 'guard_own_account',
        'guard_last_admin', 'log_user_change', 'guard_refill_insert', 'guard_reservation_insert',
        'clear_table_presence',
        -- guests
        'get_public_info', 'get_menu', 'submit_refill_request', 'get_table_requests',
        'get_open_slots', 'submit_reservation', 'get_reservation', 'cancel_reservation',
        'report_presence',
        -- staff
        'approve_reservation', 'decline_reservation', 'staff_cancel_reservation',
        'confirm_arrival', 'record_walkin', 'end_session', 'set_table_status',
        'set_dish_availability', 'advance_refill_request', 'reject_refill_request',
        'cancel_refill_request', 'log_import', 'log_own_password_change', 'get_report',
        'get_table_presence', 'reject_presence', 'unblock_devices', 'get_blocked_devices',
        'add_menu_category',
        -- scheduled
        'release_late_reservations', 'release_finished_tables', 'purge_old_contacts'])
  loop
    execute format('drop function if exists %s cascade', f.signature);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- Check (should return no rows):
--   select tablename from pg_tables where schemaname = 'public';
