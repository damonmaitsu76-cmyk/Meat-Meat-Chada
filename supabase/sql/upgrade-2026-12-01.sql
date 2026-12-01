-- =====================================================================
-- MEAT ME AT CHADA - upgrade of 2026-12-01
--
-- Brings a database built from an older schema.sql up to date. KEEPS all data.
-- Run it once in Supabase > SQL Editor. Running it again does no harm.
--
-- Adds:
--   * menu_categories: managers rename and add menu categories on the Menu screen;
--     dishes now point at a category row instead of a fixed list of four.
--   * table_presence: the dashboard lights up a table nobody is seated at while someone has
--     its QR menu open.
--   * blocked_devices: "Nobody's here" on the dashboard blocks those phones for 3 hours;
--     managers can unblock them in Settings.
-- =====================================================================

-- 1) Menu categories, starting with the four that existed before
-- Menu categories (Meats, Sides, ...). Managers add and rename them on the Menu screen. The key
-- is made once from the first label and never changes, so dishes and the CSV import keep
-- working when a label is renamed.
create table if not exists public.menu_categories (
  category_key text primary key
               check (category_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(category_key) <= 40),
  -- RULE: CATEGORY_LABEL_MAX
  label        text not null check (length(trim(label)) between 1 and 30),
  sort_order   integer not null default 0
);
-- Two categories cannot have the same label (case-insensitive).
create unique index if not exists menu_categories_label_uq on public.menu_categories (lower(trim(label)));

insert into public.menu_categories (category_key, label, sort_order) values
  ('meats',  'Meats',   1),
  ('sides',  'Sides',   2),
  ('drinks', 'Drinks',  3),
  ('add-on', 'Add-ons', 4)
on conflict (category_key) do nothing;

-- Dishes point at a category row instead of the old fixed list.
alter table public.menu_items drop constraint if exists menu_items_category_check;
alter table public.menu_items drop constraint if exists menu_items_category_fkey;
alter table public.menu_items
  add constraint menu_items_category_fkey foreign key (category)
  references public.menu_categories (category_key) on update cascade;

-- 2) Who is at a table's menu, and blocked phones

-- Who has a table's QR menu open right now. The guest page reports in every 20 seconds while
-- it is on screen, with a random id it keeps in that phone's browser; a row older than a
-- minute means they left. Only tables nobody is seated at are tracked: seating a party clears
-- them (trigger clear_table_presence). Staff see only "someone is at the menu".
create table if not exists public.table_presence (
  table_id   bigint not null references public.restaurant_tables (table_id) on delete cascade,
  device_id  uuid not null,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  primary key (table_id, device_id)
);

-- Phones staff turned away ("Nobody's here" on the dashboard). Until blocked_until, that phone
-- sees the menu as closed on every table and never shows up as present. Only that one browser
-- is blocked, so guests sharing the restaurant's Wi-Fi are not affected.
create table if not exists public.blocked_devices (
  block_id      bigint generated always as identity primary key,
  device_id     uuid not null unique,
  table_id      bigint references public.restaurant_tables (table_id) on delete set null,
  blocked_at    timestamptz not null default now(),
  blocked_until timestamptz not null,
  blocked_by    uuid references public.users (user_id) on delete set null
);

-- 5i) Seating a party answers "someone is at the menu" for that table.
create or replace function public.clear_table_presence()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.table_presence where table_id = new.table_id;
  return null;
end $$;

drop trigger if exists dining_sessions_clear_presence on public.dining_sessions;
create trigger dining_sessions_clear_presence
  after insert on public.dining_sessions
  for each row execute function public.clear_table_presence();

-- 3) Guest functions (get_menu now also sends the categories)
-- QR menu: the table number, whether ordering is open, the categories in menu order, and every
-- dish with its availability.
create or replace function public.get_menu(p_qr_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_table public.restaurant_tables;
  v_seated boolean;
begin
  select * into v_table from public.restaurant_tables
  where qr_token = p_qr_token and is_active;
  if not found then
    raise exception 'Invalid table QR code';
  end if;
  v_seated := public.has_seated_party(v_table.table_id);

  return jsonb_build_object(
    'table_number', v_table.table_number,
    -- false only when Settings asks for a seated party and nobody is seated at this table
    'can_order', v_seated or coalesce(public.get_setting('orders_need_seated_table'), 'off') <> 'on',
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('key', category_key, 'label', label)
             order by sort_order, label)
      from public.menu_categories
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'item_id', item_id, 'item_name', item_name,
               'category', category, 'is_available', is_available)
             order by item_name)
      from public.menu_items
    ), '[]'::jsonb)
  );
end $$;

-- The QR menu reports in every 20 seconds while it is on screen. A phone staff blocked is told
-- so (the page then shows the menu as closed) and is not recorded. Nothing is recorded for a
-- table that already has a party. Old rows are swept on the way.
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
  if not public.has_seated_party(v_table.table_id) then
    insert into public.table_presence (table_id, device_id)
    values (v_table.table_id, p_device_id)
    on conflict (table_id, device_id) do update set last_seen = now();
  end if;
  return jsonb_build_object('blocked', false);
end $$;

-- 4) Staff functions

-- Dashboard: tables nobody is seated at where someone has had the menu open in the last minute.
create or replace function public.get_table_presence()
returns table (table_id bigint, devices integer, since timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_role(array['staff', 'admin']);
  return query
  select p.table_id, count(*)::integer, min(p.first_seen)
  from public.table_presence p
  where p.last_seen > now() - interval '1 minute'
    and not public.has_seated_party(p.table_id)
  group by p.table_id;
end $$;

-- Dashboard, "Nobody's here": every phone present at this table is blocked for 3 hours.
-- Returns the block ids, so the dashboard can offer Undo.
create or replace function public.reject_presence(p_table_id bigint)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_ids bigint[];
begin
  perform public.assert_role(array['staff', 'admin']);

  with blocked as (
    insert into public.blocked_devices (device_id, table_id, blocked_until, blocked_by)
    select p.device_id, p_table_id, now() + interval '3 hours', auth.uid()
    from public.table_presence p
    where p.table_id = p_table_id and p.last_seen > now() - interval '1 minute'
    on conflict (device_id) do update
      set table_id = excluded.table_id, blocked_at = now(),
          blocked_until = excluded.blocked_until, blocked_by = excluded.blocked_by
    returning block_id
  )
  select coalesce(array_agg(block_id), '{}') into v_ids from blocked;

  delete from public.table_presence where table_id = p_table_id;
  perform public.log_activity('block', 'blocked_devices', p_table_id,
    jsonb_build_object('table_number',
      (select table_number from public.restaurant_tables where table_id = p_table_id),
      'devices', coalesce(array_length(v_ids, 1), 0)));
  return jsonb_build_object('block_ids', to_jsonb(v_ids));
end $$;

-- Undo on the dashboard, Unblock in Settings.
create or replace function public.unblock_devices(p_block_ids bigint[])
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_role(array['staff', 'admin']);
  delete from public.blocked_devices where block_id = any (p_block_ids);
end $$;

-- Settings (managers): phones blocked right now, newest first.
create or replace function public.get_blocked_devices()
returns table (block_id bigint, table_number integer, blocked_at timestamptz,
               blocked_until timestamptz)
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_role(array['admin']);
  delete from public.blocked_devices b where b.blocked_until <= now();
  return query
  select b.block_id, t.table_number, b.blocked_at, b.blocked_until
  from public.blocked_devices b
  left join public.restaurant_tables t on t.table_id = b.table_id
  order by b.blocked_at desc;
end $$;

-- Menu screen (managers): a new category, placed last. Its key comes from the label
-- ("Rice Bowls" -> rice-bowls, then rice-bowls-2 if that key is taken). Renaming and deleting
-- are direct edits (section 13); a category that still has dishes cannot be deleted.
create or replace function public.add_menu_category(p_label text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_label text := regexp_replace(trim(coalesce(p_label, '')), '\s+', ' ', 'g');
  v_base  text;
  v_key   text;
  v_n     integer := 1;
begin
  perform public.assert_role(array['admin']);
  if length(v_label) not between 1 and 30 then
    raise exception 'The category name must be 1 to 30 characters long.' using errcode = '23514';
  end if;
  v_base := trim(both '-' from left(trim(both '-' from
              regexp_replace(lower(v_label), '[^a-z0-9]+', '-', 'g')), 34));
  if v_base = '' then v_base := 'category'; end if;
  v_key := v_base;
  while exists (select 1 from public.menu_categories where category_key = v_key) loop
    v_n := v_n + 1;
    v_key := v_base || '-' || v_n;
  end loop;

  insert into public.menu_categories (category_key, label, sort_order)
  values (v_key, v_label,
          coalesce((select max(sort_order) from public.menu_categories), 0) + 1);
  return jsonb_build_object('key', v_key, 'label', v_label);
end $$;

-- 5) Who may read and change what. table_presence and blocked_devices get no policy: only the
--    functions above read and write them.
alter table public.menu_categories enable row level security;
alter table public.table_presence  enable row level security;
alter table public.blocked_devices enable row level security;

drop policy if exists mc_select_staff on public.menu_categories;
drop policy if exists mc_write_admin  on public.menu_categories;
create policy mc_select_staff on public.menu_categories
  for select to authenticated using ((select public.current_user_role()) is not null);
create policy mc_write_admin on public.menu_categories
  for all to authenticated
  using      ((select public.current_user_role()) = 'admin')
  with check ((select public.current_user_role()) = 'admin');

revoke all on public.menu_categories, public.table_presence, public.blocked_devices
  from anon, authenticated;
grant select on public.menu_categories to authenticated;
grant update (label), delete on public.menu_categories to authenticated;

revoke execute on function
  public.clear_table_presence(), public.report_presence(uuid, uuid),
  public.get_table_presence(), public.reject_presence(bigint),
  public.unblock_devices(bigint[]), public.get_blocked_devices(),
  public.add_menu_category(text)
from public, anon, authenticated;
grant execute on function public.report_presence(uuid, uuid) to anon, authenticated;
grant execute on function
  public.get_table_presence(),
  public.reject_presence(bigint),
  public.unblock_devices(bigint[]),
  public.get_blocked_devices(),
  public.add_menu_category(text)
to authenticated;

-- 6) Live updates for the Menu screen
do $$
begin
  alter publication supabase_realtime add table public.menu_categories;
exception when duplicate_object then
  null; -- already added
end $$;

notify pgrst, 'reload schema';

-- Checks:
--   select * from public.menu_categories order by sort_order;   four rows
