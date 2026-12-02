-- =====================================================================
-- MEAT ME AT CHADA - upgrade of 2026-12-02
--
-- Brings a database built from an older schema.sql up to date. KEEPS all data.
-- Run it once in Supabase > SQL Editor, after upgrade-2026-12-01.sql. Running it again
-- does no harm.
--
-- Changes "someone at the menu" on the dashboard:
--   * report_presence: a phone that opens another table's QR menu is taken off the first
--     table, so one phone never lights up two tables.
--   * leave_presence (new): the QR menu calls it as the page closes or reloads, so the
--     dashboard drops that phone at once instead of up to a minute later.
-- =====================================================================

-- 1) report_presence: one phone, one table
create or replace function public.report_presence(p_qr_token uuid, p_device_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_table public.restaurant_tables;
begin
  select * into v_table from public.restaurant_tables
  where qr_token = p_qr_token and is_active;
  if not found then
    raise exception 'Invalid table QR code';
  end if;
  if p_device_id is null then
    return jsonb_build_object('blocked', false);
  end if;
  if exists (select 1 from public.blocked_devices
             where device_id = p_device_id and blocked_until > now()) then
    return jsonb_build_object('blocked', true);
  end if;

  delete from public.table_presence where last_seen < now() - interval '10 minutes';
  -- One phone is at one table: opening another table's QR menu takes it off the first one.
  delete from public.table_presence
  where device_id = p_device_id and table_id <> v_table.table_id;
  if not public.has_seated_party(v_table.table_id) then
    insert into public.table_presence (table_id, device_id)
    values (v_table.table_id, p_device_id)
    on conflict (table_id, device_id) do update set last_seen = now();
  end if;
  return jsonb_build_object('blocked', false);
end $$;

-- 2) leave_presence: the page is closing
create or replace function public.leave_presence(p_qr_token uuid, p_device_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_device_id is null then return; end if;
  delete from public.table_presence p
  using public.restaurant_tables t
  where t.qr_token = p_qr_token and p.table_id = t.table_id and p.device_id = p_device_id;
end $$;

-- 3) Who may call them
revoke execute on function
  public.report_presence(uuid, uuid), public.leave_presence(uuid, uuid)
from public, anon, authenticated;
grant execute on function
  public.report_presence(uuid, uuid), public.leave_presence(uuid, uuid)
to anon, authenticated;

notify pgrst, 'reload schema';

-- Check: open table 1's QR menu on a phone, then table 2's in the same browser.
-- Within a few seconds only table 2 shows "At the menu" on the dashboard. Close the tab:
-- table 2 goes dark within 10 seconds.
