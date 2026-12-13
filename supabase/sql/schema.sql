-- =====================================================================
-- MEAT ME AT CHADA - complete database schema (Supabase / PostgreSQL)
--
-- This one file replaces the old 01_schema.sql ... 14_hardening.sql. Every function is defined
-- once, here, in its current version.
--
-- Run order (Supabase dashboard > SQL Editor, one file at a time):
--   1. reset.sql   only on a database that already has the old tables. It deletes ALL app data.
--   2. schema.sql  this file.
--   3. seed.sql    sample tables and dishes, and links the first login to an admin profile.
--   A database that already runs an older copy of this file is brought up to date, data kept,
--   by the upgrade-*.sql files next to it, oldest first.
--
-- Design rules:
--   * Guests are NOT logged in. They never touch tables directly; they only call the guest
--     functions in section 8 (security definer).
--   * Staff log in with Supabase Auth. They READ tables directly (protected by RLS) and WRITE
--     through the staff functions in section 9, so every rule is enforced in one place.
--   * Admins (managers) may also edit menu_items, the editable columns of restaurant_tables,
--     settings values and the role/status of accounts directly. Column privileges (section 13)
--     limit which columns; triggers (section 5) check the rest.
--   * Every status column has a transition table, enforced by a trigger on the table itself
--     (section 5), so no function, script or direct edit can skip a step.
--   * Occupancy has one source of truth per fact: seated dining_sessions say a table is in use,
--     approved reservations say it is booked, held_by_hand says staff held it. The status shown
--     on the floor is DERIVED from those three in the view tables_now (section 6), never stored.
--   * Reservations are stored in Philippine local time (reservation_date + reservation_time);
--     events are timestamptz.
--
-- Rules that the browser checks too are marked "RULE:" with the name of the JavaScript constant
-- in supabase/functions/_shared/rules.js. src/lib/rules.test.js fails when the two disagree.
-- =====================================================================


-- =====================================================================
-- 1. EXTENSIONS
-- If this line fails, enable pg_cron in the dashboard (Database > Extensions > pg_cron) and run
-- the file again.
-- =====================================================================

create extension if not exists pg_cron with schema pg_catalog;


-- =====================================================================
-- 2. VOCABULARY
-- The one place that says which statuses count as "open". Every query below uses these, and
-- src/lib/vocab.js mirrors them for the screens.
-- =====================================================================

-- A table request staff still have to act on.
create or replace function public.request_is_open(p_status text)
returns boolean
language sql immutable
as $$ select p_status in ('sent', 'accepted', 'ready') $$;

-- A reservation that can still change (it has not reached a final state).
create or replace function public.reservation_is_open(p_status text)
returns boolean
language sql immutable
as $$ select p_status in ('pending', 'approved') $$;


-- =====================================================================
-- 3. TABLES
-- =====================================================================

-- users: profile of each staff account. Passwords live in Supabase Auth (auth.users).
create table public.users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  -- RULE: USERNAME_PATTERN
  username   text not null unique check (username ~ '^[a-z0-9._-]{3,30}$'),
  -- RULE: ROLES
  role       text not null check (role in ('staff', 'admin')),
  status     text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now()
);

-- A table's floor status is not stored here: see the view tables_now.
create table public.restaurant_tables (
  table_id     bigint generated always as identity primary key,
  table_number integer not null unique check (table_number between 1 and 99999),
  -- RULE: MAX_TABLE_SEATS
  capacity     integer not null check (capacity between 1 and 10),
  qr_token     uuid not null unique default gen_random_uuid(),
  held_by_hand boolean not null default false,  -- staff pressed "Mark as reserved"
  is_active    boolean not null default true,
  constraint restaurant_tables_hold_needs_active check (is_active or not held_by_hand)
);

-- Menu categories (Meats, Sides, ...). Managers add and rename them on the Menu screen. The key
-- is made once from the first label and never changes, so dishes and the CSV import keep
-- working when a label is renamed.
create table public.menu_categories (
  category_key text primary key
               check (category_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(category_key) <= 40),
  -- RULE: CATEGORY_LABEL_MAX
  label        text not null check (length(trim(label)) between 1 and 30),
  sort_order   integer not null default 0
);
-- Two categories cannot have the same label (case-insensitive).
create unique index menu_categories_label_uq on public.menu_categories (lower(trim(label)));

create table public.menu_items (
  item_id      bigint generated always as identity primary key,
  -- RULE: DISH_NAME_MAX
  item_name    text not null check (length(trim(item_name)) between 1 and 80),
  category     text not null references public.menu_categories (category_key) on update cascade,
  is_available boolean not null default true,
  photo_url    text  -- optional picture in the dish-photos bucket
);
-- Same name + category = duplicate (case-insensitive). The CSV import relies on this.
create unique index menu_items_name_category_uq
  on public.menu_items (lower(item_name), category);

-- Who has a table's QR menu open right now. The guest page reports in every 20 seconds while
-- it is on screen, with a random id it keeps in that phone's browser; a row older than a
-- minute means they left. Only tables nobody is seated at are tracked: seating a party clears
-- them (trigger clear_table_presence). Staff see only "someone is at the menu".
create table public.table_presence (
  table_id   bigint not null references public.restaurant_tables (table_id) on delete cascade,
  device_id  uuid not null,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  primary key (table_id, device_id)
);

-- Phones staff turned away ("Nobody's here" on the dashboard). Until blocked_until, that phone
-- sees the menu as closed on every table and never shows up as present. Only that one browser
-- is blocked, so guests sharing the restaurant's Wi-Fi are not affected.
create table public.blocked_devices (
  block_id      bigint generated always as identity primary key,
  device_id     uuid not null unique,
  table_id      bigint references public.restaurant_tables (table_id) on delete set null,
  blocked_at    timestamptz not null default now(),
  blocked_until timestamptz not null,
  blocked_by    uuid references public.users (user_id) on delete set null
);

-- Reservation states and how they move (enforced by guard_reservation_transition):
--   pending  -> approved | declined (by staff) | expired (nobody answered in time)
--            | cancelled_by_guest
--   approved -> arrived | no_show (grace period passed) | cancelled_by_guest | cancelled_by_staff
create table public.reservations (
  reservation_id     bigint generated always as identity primary key,
  reservation_code   text not null unique check (reservation_code ~ '^CH-[A-HJ-NP-Z2-9]{6}$'),
  -- RULE: GUEST_NAME_MAX
  customer_name      text not null check (length(trim(customer_name)) between 1 and 80),
  -- Philippine mobile number as 09XXXXXXXXX (src/lib/phone.js). Empty once it is removed after
  -- the retention period; contact_removed_at then says when.
  contact_number     text check (contact_number ~ '^09[0-9]{9}$'),
  contact_removed_at timestamptz,
  -- RULE: MAX_TABLE_SEATS
  guest_count        integer not null check (guest_count between 1 and 10),
  reservation_date   date not null,
  reservation_time   time not null,
  table_id           bigint references public.restaurant_tables (table_id),
  status             text not null default 'pending'
                     check (status in ('pending', 'approved', 'arrived', 'declined', 'expired',
                                       'cancelled_by_guest', 'cancelled_by_staff', 'no_show')),
  decline_reason     text check (length(decline_reason) <= 200),
  decided_by         uuid references public.users (user_id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint reservations_contact_or_removed
    check ((contact_number is null) = (contact_removed_at is not null)),
  -- A table is assigned on approval and kept from then on. Requests that never got one keep none.
  constraint reservations_table_matches_status check (
    case status
      when 'pending'  then table_id is null
      when 'declined' then table_id is null
      when 'expired'  then table_id is null
      when 'approved' then table_id is not null
      when 'arrived'  then table_id is not null
      when 'no_show'  then table_id is not null
      when 'cancelled_by_staff' then table_id is not null
      else true  -- cancelled_by_guest: before or after approval
    end),
  constraint reservations_reason_only_when_refused
    check (decline_reason is null or status in ('declined', 'expired'))
);

-- Session states: seated -> ended_by_staff (End session) | ended_by_system (automatic release).
create table public.dining_sessions (
  session_id     bigint generated always as identity primary key,
  table_id       bigint not null references public.restaurant_tables (table_id),
  reservation_id bigint unique references public.reservations (reservation_id),
  -- A walk-in's name is optional, so it may be empty. Screens show "Walk-in" for it.
  guest_name     text check (guest_name is null or length(trim(guest_name)) between 1 and 80),
  party_size     integer not null check (party_size between 1 and 99),
  source         text not null check (source in ('reservation', 'walk_in')),
  seated_at      timestamptz not null default now(),
  ended_at       timestamptz,
  status         text not null default 'seated'
                 check (status in ('seated', 'ended_by_staff', 'ended_by_system')),
  recorded_by    uuid references public.users (user_id) on delete set null,
  constraint dining_sessions_source_matches_reservation
    check ((source = 'reservation') = (reservation_id is not null)),
  constraint dining_sessions_ended_at_matches_status
    check ((status = 'seated') = (ended_at is null))
);
-- At most one seated party per table.
create unique index dining_sessions_one_seated_per_table
  on public.dining_sessions (table_id) where status = 'seated';

create sequence public.request_number_seq;

-- Request states (enforced by guard_request_transition):
--   sent -> accepted -> ready -> served, and any open state -> rejected (by staff).
create table public.refill_requests (
  request_id     bigint generated always as identity primary key,
  request_number text not null unique,
  table_id       bigint not null references public.restaurant_tables (table_id),
  note           text check (note is null or length(note) <= 300),
  status         text not null default 'sent'
                 check (status in ('sent', 'accepted', 'ready', 'served', 'rejected')),
  client_token   uuid,  -- random per tray, so a retried send returns the first request
  created_at     timestamptz not null default now(),
  accepted_at    timestamptz,
  ready_at       timestamptz,
  served_at      timestamptz,
  rejected_at    timestamptz,
  handled_by     uuid references public.users (user_id) on delete set null,
  constraint refill_requests_times_match_status check (
        (status not in ('accepted', 'ready', 'served') or accepted_at is not null)
    and (status not in ('ready', 'served') or ready_at is not null)
    and ((status = 'served') = (served_at is not null))
    and ((status = 'rejected') = (rejected_at is not null)))
);
create unique index refill_requests_client_token_uq
  on public.refill_requests (table_id, client_token) where client_token is not null;

-- item_name is a snapshot, so old requests still read correctly if a dish is deleted later.
create table public.request_items (
  request_item_id bigint generated always as identity primary key,
  request_id      bigint not null references public.refill_requests (request_id) on delete cascade,
  item_id         bigint references public.menu_items (item_id) on delete set null,
  item_name       text not null,
  quantity        integer not null check (quantity between 1 and 20)
);

-- The known settings. The rows are created in section 15 and only their values change.
create table public.settings (
  setting_key   text primary key check (setting_key in (
                  'arrival_grace_minutes', 'slot_length_minutes', 'auto_release_minutes',
                  'opening_time', 'closing_time', 'max_pending_reservations',
                  'contact_retention_days', 'orders_need_seated_table',
                  'contact_phone', 'contact_facebook')),
  setting_value text not null
);

-- Who did it: a staff account (user_id, empty if that account was deleted later), a guest
-- (no login), or the system itself (the scheduled tasks).
create table public.activity_logs (
  log_id      bigint generated always as identity primary key,
  actor       text not null check (actor in ('staff', 'guest', 'system')),
  user_id     uuid references public.users (user_id) on delete set null,
  action      text not null,
  record_type text not null,
  record_id   bigint,
  details     jsonb,
  created_at  timestamptz not null default now(),
  constraint activity_logs_user_only_for_staff check (actor = 'staff' or user_id is null)
);

create index reservations_date_status_idx  on public.reservations (reservation_date, status);
create index reservations_table_idx        on public.reservations (table_id);
create index reservations_contact_idx      on public.reservations (contact_number) where status = 'pending';
create index dining_sessions_table_idx     on public.dining_sessions (table_id, status);
create index refill_requests_table_idx     on public.refill_requests (table_id, created_at);
create index refill_requests_status_idx    on public.refill_requests (status);
create index request_items_request_idx     on public.request_items (request_id);
create index activity_logs_created_idx     on public.activity_logs (created_at);


-- =====================================================================
-- 4. HELPER FUNCTIONS
-- =====================================================================

-- Current Philippine local time (no time zone attached).
create or replace function public.local_now()
returns timestamp
language sql stable
as $$ select now() at time zone 'Asia/Manila' $$;

-- Role of the logged-in user; null if not logged in or deactivated.
create or replace function public.current_user_role()
returns text
language sql stable security definer set search_path = public
as $$
  select role from public.users where user_id = auth.uid() and status = 'active'
$$;

-- Stops the function unless the caller has one of the given roles.
create or replace function public.assert_role(p_roles text[])
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_role text := public.current_user_role();
begin
  if v_role is null or not (v_role = any (p_roles)) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
end $$;

create or replace function public.get_setting(p_key text)
returns text
language sql stable security definer set search_path = public
as $$ select setting_value from public.settings where setting_key = p_key $$;

create or replace function public.setting_int(p_key text, p_default integer)
returns integer
language sql stable security definer set search_path = public
as $$ select coalesce(nullif(trim(public.get_setting(p_key)), '')::integer, p_default) $$;

create or replace function public.slot_minutes()
returns integer
language sql stable security definer set search_path = public
as $$ select public.setting_int('slot_length_minutes', 90) $$;

create or replace function public.grace_minutes()
returns integer
language sql stable security definer set search_path = public
as $$ select public.setting_int('arrival_grace_minutes', 15) $$;

create or replace function public.auto_release_minutes()
returns integer
language sql stable security definer set search_path = public
as $$ select public.setting_int('auto_release_minutes', 20) $$;

-- ' Call or text us at 0917 123 4567, or message us on Facebook (facebook.com/x).' or ''
-- when the restaurant has not entered its contact details in Settings yet.
create or replace function public.contact_hint()
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_phone text := nullif(trim(coalesce(public.get_setting('contact_phone'), '')), '');
  v_fb    text := nullif(regexp_replace(trim(coalesce(public.get_setting('contact_facebook'), '')),
                                        '^https?://(www\.)?', ''), '');
begin
  if v_phone is not null and v_fb is not null then
    return format(' Call or text us at %s, or message us on Facebook (%s).', v_phone, v_fb);
  elsif v_phone is not null then
    return format(' Call or text us at %s.', v_phone);
  elsif v_fb is not null then
    return format(' Message us on Facebook (%s).', v_fb);
  end if;
  return '';
end $$;

-- A staff action is logged with the account; anything without a login is the system
-- (the scheduled tasks, or someone working in the SQL editor).
create or replace function public.log_activity(
  p_action text, p_record_type text, p_record_id bigint, p_details jsonb default null,
  p_actor text default null
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_actor text := coalesce(p_actor, case when auth.uid() is null then 'system' else 'staff' end);
begin
  insert into public.activity_logs (actor, user_id, action, record_type, record_id, details)
  values (v_actor, case when v_actor = 'staff' then auth.uid() end,
          p_action, p_record_type, p_record_id, p_details);
end $$;

-- Reservation ID such as CH-7K4M2X (no 0/O/1/I so it is easy to read out loud).
create or replace function public.gen_reservation_code()
returns text
language plpgsql
as $$
declare
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code  text := '';
  i     integer;
begin
  for i in 1..6 loop
    code := code || substr(chars, 1 + floor(random() * length(chars))::integer, 1);
  end loop;
  return 'CH-' || code;
end $$;

-- Is a party seated at this table right now?
create or replace function public.has_seated_party(p_table_id bigint)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.dining_sessions
                 where table_id = p_table_id and status = 'seated')
$$;


-- =====================================================================
-- 5. TRIGGERS: transitions and guards
-- =====================================================================

-- 5a) Status transitions. Each table's allowed moves, in one place each.

create or replace function public.guard_reservation_transition()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'A new reservation starts as pending';
    end if;
  elsif new.status is distinct from old.status and (old.status, new.status) not in (
      ('pending',  'approved'),
      ('pending',  'declined'),
      ('pending',  'expired'),
      ('pending',  'cancelled_by_guest'),
      ('approved', 'arrived'),
      ('approved', 'no_show'),
      ('approved', 'cancelled_by_guest'),
      ('approved', 'cancelled_by_staff')) then
    raise exception 'A reservation cannot go from % to %', old.status, new.status;
  end if;
  return new;
end $$;

create trigger reservations_transition
  before insert or update of status on public.reservations
  for each row execute function public.guard_reservation_transition();

create or replace function public.guard_request_transition()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'sent' then
      raise exception 'A new request starts as sent';
    end if;
  elsif new.status is distinct from old.status and (old.status, new.status) not in (
      ('sent',     'accepted'),
      ('accepted', 'ready'),
      ('ready',    'served'),
      ('sent',     'rejected'),
      ('accepted', 'rejected'),
      ('ready',    'rejected')) then
    raise exception 'A request cannot go from % to %', old.status, new.status;
  end if;
  return new;
end $$;

create trigger refill_requests_transition
  before insert or update of status on public.refill_requests
  for each row execute function public.guard_request_transition();

create or replace function public.guard_session_transition()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'seated' then
      raise exception 'A new dining session starts as seated';
    end if;
  elsif new.status is distinct from old.status
        and not (old.status = 'seated' and new.status in ('ended_by_staff', 'ended_by_system')) then
    raise exception 'A dining session cannot go from % to %', old.status, new.status;
  end if;
  return new;
end $$;

create trigger dining_sessions_transition
  before insert or update of status on public.dining_sessions
  for each row execute function public.guard_session_transition();

-- 5b) updated_at. Removing an old phone number is housekeeping, not a change to the
--     reservation, so it does not move updated_at (the no-show notices go by updated_at).
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  if (to_jsonb(new) - 'contact_number' - 'contact_removed_at' - 'updated_at')
     = (to_jsonb(old) - 'contact_number' - 'contact_removed_at' - 'updated_at') then
    return new;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger reservations_updated_at
  before update on public.reservations
  for each row execute function public.set_updated_at();

-- 5c) Manager edits and deletions of dishes and tables go into activity_logs. Day-to-day
--     switches (dish availability, a table held by hand) are left out so the log stays readable.
create or replace function public.log_row_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_row jsonb;
begin
  if tg_op = 'DELETE' then v_row := to_jsonb(old); else v_row := to_jsonb(new); end if;

  if tg_op = 'UPDATE' then
    if tg_table_name = 'menu_items'
       and (to_jsonb(old) - 'is_available') = (to_jsonb(new) - 'is_available') then
      return null;
    end if;
    if tg_table_name = 'restaurant_tables'
       and (to_jsonb(old) - 'held_by_hand') = (to_jsonb(new) - 'held_by_hand') then
      return null;
    end if;
  end if;

  perform public.log_activity(lower(tg_op), tg_table_name,
    (v_row ->> case tg_table_name when 'menu_items' then 'item_id' else 'table_id' end)::bigint,
    v_row);
  return null;
end $$;

create trigger menu_items_log
  after update or delete on public.menu_items
  for each row execute function public.log_row_change();

create trigger restaurant_tables_log
  after update or delete on public.restaurant_tables
  for each row execute function public.log_row_change();

-- 5d) Removing a table or making it smaller is checked here with fresh data (the Tables screen
--     only knows what it loaded). Same lock as seating and approving, so they cannot overlap.
create or replace function public.guard_table_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_codes text;
begin
  if old.is_active and not new.is_active then
    perform pg_advisory_xact_lock(hashtext('chada_reservations'));
    if public.has_seated_party(old.table_id) then
      raise exception 'Table % has guests seated. End the session on the dashboard first.', old.table_number;
    end if;
    select string_agg(r.reservation_code, ', ' order by r.reservation_code) into v_codes
    from public.reservations r
    where r.table_id = old.table_id and r.status = 'approved';
    if v_codes is not null then
      raise exception 'Table % still has approved bookings (%). Remove it once they are done.',
        old.table_number, v_codes;
    end if;
    new.held_by_hand := false;  -- a removed table holds nothing
  end if;

  if new.capacity < old.capacity
     and exists (select 1 from public.reservations r
                 where r.table_id = old.table_id and r.status = 'approved'
                   and r.guest_count > new.capacity) then
    raise exception 'Table % has an approved booking for more than % guests. Cancel or move it first.',
      old.table_number, new.capacity;
  end if;

  return new;
end $$;

create trigger restaurant_tables_guard
  before update on public.restaurant_tables
  for each row execute function public.guard_table_change();

-- 5e) Accounts: nobody changes their own role or deactivates themselves, and the last active
--     admin stays (the lock makes two admins demoting each other at once take turns).
create or replace function public.guard_own_account()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() is not null
     and old.user_id = auth.uid()
     and (new.role is distinct from old.role or new.status is distinct from old.status) then
    raise exception 'You cannot change your own role or deactivate your own account';
  end if;
  return new;
end $$;

create trigger users_guard_own
  before update on public.users
  for each row execute function public.guard_own_account();

create or replace function public.guard_last_admin()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if old.role = 'admin' and old.status = 'active'
     and (new.role is distinct from 'admin' or new.status is distinct from 'active') then
    perform pg_advisory_xact_lock(hashtext('chada_admins'));
    if not exists (select 1 from public.users u
                   where u.role = 'admin' and u.status = 'active' and u.user_id <> old.user_id) then
      raise exception 'There must always be at least one active manager account.';
    end if;
  end if;
  return new;
end $$;

create trigger users_guard_last_admin
  before update on public.users
  for each row execute function public.guard_last_admin();

create or replace function public.log_user_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.role is distinct from old.role or new.status is distinct from old.status then
    perform public.log_activity('update_account', 'users', null,
      jsonb_build_object('username', new.username,
                         'role', new.role,     'previous_role', old.role,
                         'status', new.status, 'previous_status', old.status));
  end if;
  return null;
end $$;

create trigger users_log
  after update on public.users
  for each row execute function public.log_user_change();

-- 5f) Spam limits on the guest side.
-- A table sends at most one new request every 20 seconds.
create or replace function public.guard_refill_insert()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from public.refill_requests r
             where r.table_id = new.table_id
               and r.created_at > now() - interval '20 seconds') then
    raise exception 'Please wait a few seconds before sending another request.';
  end if;
  return new;
end $$;

create trigger refill_requests_guard
  before insert on public.refill_requests
  for each row execute function public.guard_refill_insert();

-- At most max_pending_reservations unanswered online bookings at once (0 = no cap).
create or replace function public.guard_reservation_insert()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_cap integer := public.setting_int('max_pending_reservations', 40);
begin
  if v_cap > 0
     and (select count(*) from public.reservations where status = 'pending') >= v_cap then
    raise exception '%', 'Online reservations are full for the moment.'
      || coalesce(nullif(public.contact_hint(), ''), ' Please try again later.');
  end if;
  return new;
end $$;

create trigger reservations_guard
  before insert on public.reservations
  for each row execute function public.guard_reservation_insert();

-- 5i) Seating a party answers "someone is at the menu" for that table.
create or replace function public.clear_table_presence()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.table_presence where table_id = new.table_id;
  return null;
end $$;

create trigger dining_sessions_clear_presence
  after insert on public.dining_sessions
  for each row execute function public.clear_table_presence();


-- =====================================================================
-- 6. TABLE STATUS, DERIVED
-- dining    a party is seated (dining_sessions)
-- reserved  an approved booking's time has come and its guests are not seated yet
--           (reservations), or staff held the table by hand (held_by_hand)
-- available otherwise
-- The view runs with the permissions of whoever reads it, so RLS still applies.
-- =====================================================================

create or replace view public.tables_now
with (security_invoker = true) as
select t.table_id,
       t.table_number,
       t.capacity,
       t.qr_token,
       t.is_active,
       t.held_by_hand,
       case
         when s.session_id is not null then 'dining'
         when t.held_by_hand or h.reservation_id is not null then 'reserved'
         else 'available'
       end as status,
       s.session_id,
       h.reservation_id as held_for_reservation_id
from public.restaurant_tables t
left join public.dining_sessions s
       on s.table_id = t.table_id and s.status = 'seated'
left join lateral (
  select r.reservation_id
  from public.reservations r
  where r.table_id = t.table_id
    and r.status = 'approved'
    and (r.reservation_date + r.reservation_time) <= public.local_now()
  order by r.reservation_date, r.reservation_time
  limit 1
) h on true;


-- =====================================================================
-- 7. SLOT LOGIC (shared by the reservation form and staff approval)
-- Tables that are free for a whole time slot starting at p_start (local time): no APPROVED
-- reservation and no SEATED session overlapping [p_start, p_start + slot length). A party that
-- stays past its slot keeps blocking the table, with a 30-minute buffer from now.
-- =====================================================================

create or replace function public.tables_free_at(
  p_start timestamp, p_exclude_reservation bigint default null
)
returns setof public.restaurant_tables
language sql stable security definer set search_path = public
as $$
  select t.*
  from public.restaurant_tables t
  where t.is_active
    and not exists (
      select 1 from public.reservations r
      where r.table_id = t.table_id
        and r.status = 'approved'
        and r.reservation_id is distinct from p_exclude_reservation
        and (r.reservation_date + r.reservation_time) < p_start + make_interval(mins => public.slot_minutes())
        and (r.reservation_date + r.reservation_time) + make_interval(mins => public.slot_minutes()) > p_start
    )
    and not exists (
      select 1 from public.dining_sessions s
      where s.table_id = t.table_id
        and s.status = 'seated'
        and (s.seated_at at time zone 'Asia/Manila') < p_start + make_interval(mins => public.slot_minutes())
        and greatest(
          (s.seated_at at time zone 'Asia/Manila') + make_interval(mins => public.slot_minutes()),
          public.local_now() + interval '30 minutes'
        ) > p_start
    )
$$;


-- =====================================================================
-- 8. GUEST FUNCTIONS - called without a login
-- =====================================================================

-- What every guest page may know: the biggest party one table seats and how to reach the
-- restaurant. Empty contact fields mean they were not entered in Settings yet.
create or replace function public.get_public_info()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'max_party_size',   coalesce((select max(capacity) from public.restaurant_tables where is_active), 0),
    'contact_phone',    coalesce(nullif(trim(public.get_setting('contact_phone')), ''), ''),
    'contact_facebook', coalesce(nullif(trim(public.get_setting('contact_facebook')), ''), ''))
$$;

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
               'category', category, 'is_available', is_available,
               'photo_url', photo_url)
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

-- The QR menu calls this as the page closes (tab closed, reload, another page), so the
-- dashboard stops showing that phone at once instead of a minute later. Only that one
-- phone's row at that one table goes; anything else stays as it is.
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

-- Send a table request.  p_items = [{"item_id": 1, "quantity": 2}, ...]
-- p_client_token is random per tray: sending the same tray again returns the first request.
create or replace function public.submit_refill_request(
  p_qr_token uuid, p_note text, p_items jsonb, p_client_token uuid default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_table      public.restaurant_tables;
  v_request_id bigint;
  v_number     text;
  v_status     text;
  v_bad        integer;
  v_lines      integer;
begin
  select * into v_table from public.restaurant_tables
  where qr_token = p_qr_token and is_active;
  if not found then
    raise exception 'Invalid table QR code';
  end if;

  -- a retry comes first, so it is answered even if a rule below would refuse a new request now
  if p_client_token is not null then
    select request_number, status into v_number, v_status
    from public.refill_requests
    where table_id = v_table.table_id and client_token = p_client_token;
    if found then
      return jsonb_build_object('request_number', v_number, 'status', v_status);
    end if;
  end if;

  -- Optional (Settings > Tables): only a table with a seated party can order, so a photo of
  -- the QR code is useless away from the restaurant.
  if coalesce(public.get_setting('orders_need_seated_table'), 'off') = 'on'
     and not public.has_seated_party(v_table.table_id) then
    raise exception 'Ordering opens once staff seat your table. Please ask a staff member.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Choose at least one dish';
  end if;
  v_lines := jsonb_array_length(p_items);
  if v_lines = 0 then
    raise exception 'Choose at least one dish';
  end if;
  if v_lines > 100 then
    raise exception 'One request holds up to 100 different dishes. Send the rest as a second request.';
  end if;

  -- spam guard: at most 5 requests that staff have not looked at yet ('sent')
  if (select count(*) from public.refill_requests
      where table_id = v_table.table_id and status = 'sent') >= 5 then
    raise exception 'Staff have not answered your last few requests yet. Please wait a moment, then send this one.';
  end if;

  select count(*) into v_bad
  from (
    select (e ->> 'item_id')::bigint as item_id, (e ->> 'quantity')::integer as qty
    from jsonb_array_elements(p_items) e
  ) x
  left join public.menu_items m on m.item_id = x.item_id
  where m.item_id is null or not m.is_available
     or x.qty is null or x.qty < 1 or x.qty > 20;
  if v_bad > 0 then
    raise exception 'One or more dishes are unavailable or invalid';
  end if;

  v_number := 'R-' || lpad(nextval('public.request_number_seq')::text, 4, '0');

  begin
    insert into public.refill_requests (request_number, table_id, note, client_token)
    values (v_number, v_table.table_id, left(nullif(trim(p_note), ''), 300), p_client_token)
    returning request_id into v_request_id;
  exception when unique_violation then
    -- two copies of the same tray arrived at the same moment: the other one won
    if p_client_token is null then raise; end if;
    select request_number, status into v_number, v_status
    from public.refill_requests
    where table_id = v_table.table_id and client_token = p_client_token;
    return jsonb_build_object('request_number', v_number, 'status', v_status);
  end;

  insert into public.request_items (request_id, item_id, item_name, quantity)
  select v_request_id, m.item_id, m.item_name, least(sum(x.qty), 20)::integer
  from (
    select (e ->> 'item_id')::bigint as item_id, (e ->> 'quantity')::integer as qty
    from jsonb_array_elements(p_items) e
  ) x
  join public.menu_items m on m.item_id = x.item_id
  group by m.item_id, m.item_name;

  return jsonb_build_object('request_number', v_number, 'status', 'sent');
end $$;

-- Request status screen: the requests of the party at this table, newest first.
--   * A party is seated: requests sent since they sat down.
--   * Nobody is seated: requests sent since the last party left, and at most 3 hours back.
-- So guests never see (or "Order again") what the party before them asked for.
-- Notes stay with the staff. Guests poll this, because they cannot use Realtime.
create or replace function public.get_table_requests(p_qr_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_table_id bigint;
  v_since    timestamptz;
begin
  select table_id into v_table_id from public.restaurant_tables
  where qr_token = p_qr_token and is_active;
  if not found then
    raise exception 'Invalid table QR code';
  end if;

  select seated_at into v_since from public.dining_sessions
  where table_id = v_table_id and status = 'seated';
  if v_since is null then
    select greatest(coalesce(max(ended_at), '-infinity'::timestamptz), now() - interval '3 hours')
      into v_since
    from public.dining_sessions
    where table_id = v_table_id;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'request_number', r.request_number,
             'status', r.status,
             'created_at', r.created_at,
             'items', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'item_id', i.item_id, 'item_name', i.item_name, 'quantity', i.quantity)
                      order by i.item_name)
               from public.request_items i where i.request_id = r.request_id
             ), '[]'::jsonb))
           order by r.created_at desc)
    from public.refill_requests r
    where r.table_id = v_table_id
      and r.created_at >= v_since
  ), '[]'::jsonb);
end $$;

-- Reservation form: every slot of the day, is_open = false when fully booked or past.
create or replace function public.get_open_slots(p_date date, p_guests integer)
returns table (slot_time time, is_open boolean)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_open  time;
  v_close time;
  v_len   integer := public.slot_minutes();
begin
  if p_guests is null or p_guests < 1 then
    raise exception 'Invalid number of guests';
  end if;
  v_open  := coalesce(nullif(public.get_setting('opening_time'), '')::time, '11:00');
  v_close := coalesce(nullif(public.get_setting('closing_time'), '')::time, '23:00');

  return query
  select g::time,
         (g > public.local_now()
          and exists (select 1 from public.tables_free_at(g) t where t.capacity >= p_guests))
  from generate_series(
         p_date + v_open,
         p_date + v_close - make_interval(mins => v_len),
         interval '30 minutes') as g;
end $$;

-- Send a reservation request (it starts as pending). The reservation_code is made now so the
-- guest's phone can follow the request, but the page only SHOWS it once it is approved.
-- The same name, number, party, date and time that is still pending is the same request, so
-- a retry returns the first one. The lock makes two taps at once take turns.
create or replace function public.submit_reservation(
  p_name text, p_contact text, p_guests integer, p_date date, p_time time
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_code text;
  v_max  integer;
begin
  p_name    := trim(p_name);
  p_contact := regexp_replace(trim(coalesce(p_contact, '')), '[\s().-]', '', 'g');

  -- RULE: GUEST_NAME_MAX
  if coalesce(p_name, '') = '' or length(p_name) > 80 then
    raise exception 'Please enter your name';
  end if;
  -- RULE: src/lib/phone.js
  if p_contact !~ '^(\+63|63|0)9[0-9]{9}$' then
    raise exception 'Please enter a valid Philippine mobile number, like 0917 123 4567';
  end if;
  p_contact := '0' || right(p_contact, 10);

  select max(capacity) into v_max from public.restaurant_tables where is_active;
  if p_guests is null or p_guests < 1 or p_guests > coalesce(v_max, 0) then
    raise exception '%', format('Online bookings take up to %s guests.', coalesce(v_max, 0))
      || coalesce(nullif(public.contact_hint(), ''), ' For a bigger group, please contact the restaurant.');
  end if;

  -- RULE: MAX_DAYS_AHEAD
  if p_date is null or p_date > public.local_now()::date + 60 then
    raise exception 'Please choose a date within the next 60 days';
  end if;

  perform pg_advisory_xact_lock(hashtext('chada_submit:' || p_contact));

  select reservation_code into v_code
  from public.reservations
  where contact_number = p_contact and status = 'pending'
    and reservation_date = p_date and reservation_time = p_time
    and guest_count = p_guests and customer_name = p_name
  limit 1;
  if v_code is not null then
    return jsonb_build_object('reservation_code', v_code, 'status', 'pending');
  end if;

  if not exists (
    select 1 from public.get_open_slots(p_date, p_guests) s
    where s.slot_time = p_time and s.is_open
  ) then
    raise exception 'That time slot is no longer available';
  end if;

  if (select count(*) from public.reservations
      where contact_number = p_contact and status = 'pending') >= 3 then
    raise exception '%', 'You already have 3 reservation requests waiting for an answer.'
      || coalesce(nullif(public.contact_hint(), ''), ' Please wait for the restaurant to reply.');
  end if;

  loop
    v_code := public.gen_reservation_code();
    begin
      insert into public.reservations
        (reservation_code, customer_name, contact_number, guest_count,
         reservation_date, reservation_time)
      values (v_code, p_name, p_contact, p_guests, p_date, p_time);
      exit;
    exception when unique_violation then
      null; -- extremely rare code clash: try another code
    end;
  end loop;

  return jsonb_build_object('reservation_code', v_code, 'status', 'pending');
end $$;

-- Look up a reservation: its ID and the last 4 digits of the phone number it was booked with.
create or replace function public.get_reservation(p_code text, p_phone_last4 text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'reservation_code', reservation_code,
    'customer_name',    customer_name,
    'guest_count',      guest_count,
    'reservation_date', reservation_date,
    'reservation_time', reservation_time,
    'status',           status,
    'decline_reason',   decline_reason)
  from public.reservations
  where reservation_code = upper(trim(p_code))
    and trim(p_phone_last4) ~ '^[0-9]{4}$'
    and right(contact_number, 4) = trim(p_phone_last4)
$$;

-- The guest cancels their own booking (pending or approved). Same message for a wrong ID, a
-- wrong phone and a booking that is already closed.
create or replace function public.cancel_reservation(p_code text, p_phone_last4 text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  r public.reservations;
begin
  update public.reservations
     set status = 'cancelled_by_guest'
   where reservation_code = upper(trim(p_code))
     and trim(coalesce(p_phone_last4, '')) ~ '^[0-9]{4}$'
     and right(contact_number, 4) = trim(p_phone_last4)
     and public.reservation_is_open(status)
  returning * into r;

  if r.reservation_id is null then
    raise exception 'Reservation not found or can no longer be cancelled';
  end if;

  perform public.log_activity('guest_cancel', 'reservation', r.reservation_id,
    jsonb_build_object('reservation_code', r.reservation_code), 'guest');
  return jsonb_build_object('status', 'cancelled_by_guest');
end $$;


-- =====================================================================
-- 9. STAFF FUNCTIONS - called by logged-in staff and admins
-- =====================================================================

create or replace function public.approve_reservation(
  p_reservation_id bigint, p_table_id bigint default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  r       public.reservations;
  v_start timestamp;
  v_table public.restaurant_tables;
begin
  perform public.assert_role(array['staff', 'admin']);
  -- one approval at a time, so two requests can never take the same table
  perform pg_advisory_xact_lock(hashtext('chada_reservations'));

  select * into r from public.reservations where reservation_id = p_reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if r.status <> 'pending' then
    raise exception 'Only pending reservations can be approved (current status: %)', r.status;
  end if;

  v_start := r.reservation_date + r.reservation_time;
  if v_start + make_interval(mins => public.grace_minutes()) <= public.local_now() then
    raise exception 'This reservation time has already passed';
  end if;

  if p_table_id is null then
    -- the smallest free table that fits the party
    select t.* into v_table
    from public.tables_free_at(v_start, r.reservation_id) t
    where t.capacity >= r.guest_count
    order by t.capacity, t.table_number
    limit 1;
  else
    select t.* into v_table
    from public.tables_free_at(v_start, r.reservation_id) t
    where t.table_id = p_table_id and t.capacity >= r.guest_count;
  end if;
  if not found then
    raise exception 'No free table fits this reservation at that time';
  end if;

  update public.reservations
     set status = 'approved', table_id = v_table.table_id, decided_by = auth.uid()
   where reservation_id = r.reservation_id;

  perform public.log_activity('approve', 'reservation', r.reservation_id,
    jsonb_build_object('reservation_code', r.reservation_code, 'table_number', v_table.table_number));

  return jsonb_build_object('reservation_code', r.reservation_code,
                            'table_number', v_table.table_number);
end $$;

create or replace function public.decline_reservation(
  p_reservation_id bigint, p_reason text default null
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r        public.reservations;
  v_reason text := left(nullif(trim(p_reason), ''), 200);
begin
  perform public.assert_role(array['staff', 'admin']);

  select * into r from public.reservations where reservation_id = p_reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if r.status <> 'pending' then
    raise exception 'Only pending reservations can be declined (current status: %)', r.status;
  end if;

  update public.reservations
     set status = 'declined', decided_by = auth.uid(), decline_reason = v_reason
   where reservation_id = r.reservation_id;

  perform public.log_activity('decline', 'reservation', r.reservation_id,
    jsonb_build_object('reservation_code', r.reservation_code, 'reason', v_reason));
end $$;

create or replace function public.staff_cancel_reservation(
  p_reservation_id bigint, p_reason text default null
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r public.reservations;
begin
  perform public.assert_role(array['staff', 'admin']);

  select * into r from public.reservations where reservation_id = p_reservation_id for update;
  if not found then raise exception 'Reservation not found'; end if;
  if r.status <> 'approved' then
    raise exception 'Reservation cannot be cancelled by staff (current status: %)', r.status;
  end if;

  update public.reservations set status = 'cancelled_by_staff'
   where reservation_id = r.reservation_id;

  perform public.log_activity('staff_cancel', 'reservation', r.reservation_id,
    jsonb_build_object('reservation_code', r.reservation_code, 'reason', nullif(trim(p_reason), '')));
end $$;

-- A guest with a booking arrives. Staff may seat them at another table if it is free and big
-- enough (their own table can be taken by a party that stayed on).
create or replace function public.confirm_arrival(p_code text, p_table_id bigint default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  r        public.reservations;
  v_table  public.restaurant_tables;
  v_target bigint;
begin
  perform public.assert_role(array['staff', 'admin']);
  perform pg_advisory_xact_lock(hashtext('chada_reservations'));

  select * into r from public.reservations
  where reservation_code = upper(trim(p_code)) for update;
  if not found then raise exception 'Reservation ID not found'; end if;
  if r.status <> 'approved' then
    raise exception 'This reservation is not approved (current status: %)', r.status;
  end if;
  if r.reservation_date <> public.local_now()::date then
    raise exception 'This reservation is not for today';
  end if;

  v_target := coalesce(p_table_id, r.table_id);
  select * into v_table from public.restaurant_tables where table_id = v_target and is_active;
  if not found then raise exception 'Table not found'; end if;
  if public.has_seated_party(v_target) then
    raise exception 'Table % is still occupied. Seat the guests at another table, or end that session first.',
      v_table.table_number;
  end if;

  if v_target <> r.table_id then
    if v_table.capacity < r.guest_count then
      raise exception 'Table % seats %, but this party is %.',
        v_table.table_number, v_table.capacity, r.guest_count;
    end if;
    if not exists (select 1 from public.tables_free_at(public.local_now(), r.reservation_id) t
                   where t.table_id = v_target) then
      raise exception 'Table % is booked or in use around this time. Choose another table.',
        v_table.table_number;
    end if;
  end if;

  insert into public.dining_sessions
    (table_id, reservation_id, guest_name, party_size, source, recorded_by)
  values (v_target, r.reservation_id, r.customer_name, r.guest_count, 'reservation', auth.uid());

  -- seating guests ends a hold by hand on that table
  update public.restaurant_tables set held_by_hand = false
   where table_id = v_target and held_by_hand;

  update public.reservations set status = 'arrived', table_id = v_target
   where reservation_id = r.reservation_id;

  perform public.log_activity('arrive', 'reservation', r.reservation_id,
    jsonb_build_object('reservation_code', r.reservation_code, 'table_number', v_table.table_number));

  return jsonb_build_object('table_number', v_table.table_number);
end $$;

-- Seat a walk-in. The name is optional (null = no name given).
create or replace function public.record_walkin(
  p_name text, p_party_size integer, p_table_id bigint
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_table        public.restaurant_tables;
  v_session      bigint;
  v_booking_time text;
begin
  perform public.assert_role(array['staff', 'admin']);
  perform pg_advisory_xact_lock(hashtext('chada_reservations'));

  if p_party_size is null or p_party_size < 1 then raise exception 'Invalid party size'; end if;

  select * into v_table from public.restaurant_tables where table_id = p_table_id and is_active;
  if not found then raise exception 'Table not found'; end if;
  if public.has_seated_party(p_table_id) then
    raise exception 'Table % already has guests seated.', v_table.table_number;
  end if;
  if v_table.held_by_hand then
    raise exception 'Table % is held. Mark it as available first.', v_table.table_number;
  end if;

  if not exists (
    select 1 from public.tables_free_at(public.local_now()) t
    where t.table_id = p_table_id
  ) then
    select to_char(r.reservation_time, 'HH12:MI AM') into v_booking_time
    from public.reservations r
    where r.table_id = p_table_id
      and r.status = 'approved'
      and (r.reservation_date + r.reservation_time) < public.local_now() + make_interval(mins => public.slot_minutes())
      and (r.reservation_date + r.reservation_time) + make_interval(mins => public.slot_minutes()) > public.local_now()
    order by r.reservation_date, r.reservation_time
    limit 1;

    raise exception 'Table % is booked for % today. Choose another table.',
      v_table.table_number, coalesce(v_booking_time, 'an active session');
  end if;

  insert into public.dining_sessions (table_id, guest_name, party_size, source, recorded_by)
  values (p_table_id, nullif(left(trim(coalesce(p_name, '')), 80), ''), p_party_size, 'walk_in', auth.uid())
  returning session_id into v_session;

  return jsonb_build_object('session_id', v_session, 'table_number', v_table.table_number);
end $$;

-- The party left: close the session. The table is free again (tables_now derives it).
create or replace function public.end_session(p_session_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_role(array['staff', 'admin']);

  update public.dining_sessions
     set status = 'ended_by_staff', ended_at = now()
   where session_id = p_session_id and status = 'seated';
  if not found then
    raise exception 'Session not found or already finished';
  end if;
end $$;

-- "Mark as reserved" / "Mark as available" on the floor view. Only the hold by hand changes:
--   * 'dining' comes only from seating guests;
--   * a table with seated guests cannot be changed (End session does that);
--   * a table held for an approved booking whose time has come is freed by cancelling the booking.
create or replace function public.set_table_status(p_table_id bigint, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_table public.restaurant_tables;
  v_hold  text;
begin
  perform public.assert_role(array['staff', 'admin']);
  perform pg_advisory_xact_lock(hashtext('chada_reservations'));

  if p_status = 'dining' then
    raise exception 'A table becomes dining only when guests are seated';
  end if;
  if p_status is null or p_status not in ('available', 'reserved') then
    raise exception 'Invalid table status';
  end if;

  select * into v_table from public.restaurant_tables where table_id = p_table_id and is_active;
  if not found then raise exception 'Table not found'; end if;

  if public.has_seated_party(p_table_id) then
    raise exception 'Guests are seated at Table %. End the session first.', v_table.table_number;
  end if;

  if p_status = 'available' then
    select r.reservation_code into v_hold
    from public.reservations r
    where r.table_id = p_table_id
      and r.status = 'approved'
      and (r.reservation_date + r.reservation_time) <= public.local_now()
    order by r.reservation_date, r.reservation_time
    limit 1;
    if v_hold is not null then
      raise exception 'Table % is held for %. Cancel that reservation to free the table.',
        v_table.table_number, v_hold;
    end if;
  end if;

  update public.restaurant_tables set held_by_hand = (p_status = 'reserved')
   where table_id = p_table_id;
end $$;

-- Staff switch dish availability (admins can also edit the row directly).
create or replace function public.set_dish_availability(p_item_id bigint, p_available boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_role(array['staff', 'admin']);
  update public.menu_items set is_available = p_available where item_id = p_item_id;
  if not found then raise exception 'Dish not found'; end if;
end $$;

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

-- Move a table request one step: sent -> accepted -> ready -> served.
-- (guard_request_transition refuses any other move, whoever makes it.)
create or replace function public.advance_refill_request(p_request_id bigint, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r      public.refill_requests;
  v_next text;
begin
  perform public.assert_role(array['staff', 'admin']);

  select * into r from public.refill_requests where request_id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if r.status = 'rejected' then raise exception 'This request was rejected'; end if;

  v_next := case r.status when 'sent' then 'accepted' when 'accepted' then 'ready'
                          when 'ready' then 'served' end;
  if v_next is null or p_status is distinct from v_next then
    raise exception 'Request is already %', r.status;
  end if;

  update public.refill_requests
     set status      = v_next,
         accepted_at = case when v_next = 'accepted' then now() else accepted_at end,
         ready_at    = case when v_next = 'ready'    then now() else ready_at end,
         served_at   = case when v_next = 'served'   then now() else served_at end,
         handled_by  = auth.uid()
   where request_id = r.request_id;
end $$;

-- For a request that is not real (a prank, the wrong table). It leaves the queue and the reports.
create or replace function public.reject_refill_request(p_request_id bigint)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r        public.refill_requests;
  v_number integer;
begin
  perform public.assert_role(array['staff', 'admin']);

  select * into r from public.refill_requests where request_id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if not public.request_is_open(r.status) then
    raise exception 'Only open requests can be rejected (current status: %)', r.status;
  end if;

  update public.refill_requests
     set status = 'rejected', rejected_at = now(), handled_by = auth.uid()
   where request_id = r.request_id;

  select table_number into v_number from public.restaurant_tables where table_id = r.table_id;
  perform public.log_activity('reject', 'refill_request', r.request_id,
    jsonb_build_object('request_number', r.request_number, 'table_number', v_number));
end $$;

-- The CSV import screen calls this once after an upload.
create or replace function public.log_import(
  p_record_type text, p_imported integer, p_skipped integer, p_failed integer
)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.assert_role(array['admin']);
  perform public.log_activity('import', p_record_type, null,
    jsonb_build_object('imported', p_imported, 'skipped', p_skipped, 'failed', p_failed));
end $$;

-- Staff change their own password in the browser (Supabase Auth); this records that they did.
create or replace function public.log_own_password_change()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_username text;
begin
  perform public.assert_role(array['staff', 'admin']);
  select username into v_username from public.users where user_id = auth.uid();
  perform public.log_activity('change_own_password', 'users', null,
    jsonb_build_object('username', v_username));
end $$;


-- =====================================================================
-- 10. REPORTS (admins only)
-- One call returns every number the Reports screen shows, already added up.
--   reservations   counted by their reservation date, by their status now
--   guests served  party sizes of every dining session seated in the period
--   requests       counted by the day they were sent; rejected ones are counted apart
--   refill wait    time from "sent" to "served", for served requests only
-- Days are Philippine local days.
-- =====================================================================

create or replace function public.get_report(p_from date, p_to date)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_res   jsonb;
  v_sess  jsonb;
  v_req   jsonb;
  v_daily jsonb;
begin
  perform public.assert_role(array['admin']);

  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Choose a valid date range';
  end if;
  if p_to - p_from > 366 then
    raise exception 'Choose a range of one year or less';
  end if;

  select jsonb_build_object(
           'total',              count(*),
           'pending',            count(*) filter (where status = 'pending'),
           'approved',           count(*) filter (where status = 'approved'),
           'arrived',            count(*) filter (where status = 'arrived'),
           'no_show',            count(*) filter (where status = 'no_show'),
           'declined',           count(*) filter (where status = 'declined'),
           'expired',            count(*) filter (where status = 'expired'),
           'cancelled_by_guest', count(*) filter (where status = 'cancelled_by_guest'),
           'cancelled_by_staff', count(*) filter (where status = 'cancelled_by_staff'))
    into v_res
    from public.reservations
   where reservation_date between p_from and p_to;

  select jsonb_build_object(
           'parties',            count(*),
           'guests',             coalesce(sum(party_size), 0),
           'walk_in_guests',     coalesce(sum(party_size) filter (where source = 'walk_in'), 0),
           'reservation_guests', coalesce(sum(party_size) filter (where source = 'reservation'), 0),
           'ended_by_system',    count(*) filter (where status = 'ended_by_system'))
    into v_sess
    from public.dining_sessions
   where (seated_at at time zone 'Asia/Manila')::date between p_from and p_to;

  select jsonb_build_object(
           'total',    count(*) filter (where status <> 'rejected'),
           'served',   count(*) filter (where status = 'served'),
           'rejected', count(*) filter (where status = 'rejected'),
           'avg_serve_minutes',
             round(((avg(extract(epoch from (served_at - created_at)))
                     filter (where status = 'served')) / 60)::numeric, 1))
    into v_req
    from public.refill_requests
   where (created_at at time zone 'Asia/Manila')::date between p_from and p_to;

  -- one row per day of the range, including days with nothing in them
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'day',          d.day,
             'reservations', coalesce(r.total, 0),
             'arrived',      coalesce(r.arrived, 0),
             'no_shows',     coalesce(r.no_shows, 0),
             'guests',       coalesce(s.guests, 0),
             'requests',     coalesce(q.total, 0))
           order by d.day), '[]'::jsonb)
    into v_daily
    from generate_series(0, p_to - p_from) as g(n)
   cross join lateral (select p_from + g.n as day) d
    left join (
      select reservation_date as day,
             count(*) as total,
             count(*) filter (where status = 'arrived') as arrived,
             count(*) filter (where status = 'no_show') as no_shows
        from public.reservations
       where reservation_date between p_from and p_to
       group by reservation_date
    ) r on r.day = d.day
    left join (
      select (seated_at at time zone 'Asia/Manila')::date as day, sum(party_size) as guests
        from public.dining_sessions
       where (seated_at at time zone 'Asia/Manila')::date between p_from and p_to
       group by 1
    ) s on s.day = d.day
    left join (
      select (created_at at time zone 'Asia/Manila')::date as day, count(*) as total
        from public.refill_requests
       where (created_at at time zone 'Asia/Manila')::date between p_from and p_to
         and status <> 'rejected'
       group by 1
    ) q on q.day = d.day;

  return jsonb_build_object(
    'reservations', v_res,
    'sessions',     v_sess,
    'requests',     v_req,
    'daily',        v_daily);
end $$;


-- =====================================================================
-- 11. SCHEDULED TASKS (pg_cron, section 14). Nobody else can call these.
-- =====================================================================

-- Every minute:
--   * an approved booking whose guests did not arrive within the grace period -> no_show;
--   * a request nobody answered before the guest's time (plus the grace period) -> expired.
--     (approve_reservation would refuse it anyway.)
-- Holding the table when a booking's time comes needs no task: tables_now derives it.
create or replace function public.release_late_reservations()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  r       record;
  v_count integer := 0;
  v_now   timestamp := public.local_now();
  v_grace integer := public.grace_minutes();
begin
  for r in
    select reservation_id, reservation_code
    from public.reservations
    where status = 'approved'
      and (reservation_date + reservation_time) + make_interval(mins => v_grace) <= v_now
    for update
  loop
    update public.reservations set status = 'no_show' where reservation_id = r.reservation_id;
    perform public.log_activity('no_show', 'reservation', r.reservation_id,
      jsonb_build_object('reservation_code', r.reservation_code), 'system');
    v_count := v_count + 1;
  end loop;

  for r in
    select reservation_id, reservation_code
    from public.reservations
    where status = 'pending'
      and (reservation_date + reservation_time) + make_interval(mins => v_grace) <= v_now
    for update
  loop
    update public.reservations
       set status = 'expired',
           decline_reason = 'Sorry, we could not confirm this booking in time. Please book again.'
     where reservation_id = r.reservation_id;
    perform public.log_activity('expire', 'reservation', r.reservation_id,
      jsonb_build_object('reservation_code', r.reservation_code), 'system');
    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

-- Every minute: a seated party's session ends by itself when ALL of these are true:
--   * the party has been seated longer than the time slot;
--   * it sent at least one request (not rejected) since it sat down;
--   * every one of those requests is served;
--   * nothing was requested or served for auto_release_minutes (0 = switched off).
-- A party that never ordered is left alone: staff press "End session".
create or replace function public.release_finished_tables()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  s       record;
  v_count integer := 0;
  v_now   timestamptz := now();
  v_slot  integer := public.slot_minutes();
  v_quiet integer := public.auto_release_minutes();
begin
  if v_quiet <= 0 then
    return 0;
  end if;

  -- same lock as seating and approving, so a release cannot overlap them
  perform pg_advisory_xact_lock(hashtext('chada_reservations'));

  for s in
    select ds.session_id, ds.guest_name, t.table_number
    from public.dining_sessions ds
    join public.restaurant_tables t on t.table_id = ds.table_id
    where ds.status = 'seated'
      and ds.seated_at + make_interval(mins => v_slot) <= v_now
      and exists (select 1 from public.refill_requests r
                  where r.table_id = ds.table_id and r.created_at >= ds.seated_at
                    and r.status <> 'rejected')
      and not exists (select 1 from public.refill_requests r
                      where r.table_id = ds.table_id and r.created_at >= ds.seated_at
                        and public.request_is_open(r.status))
      and (select max(r.served_at) from public.refill_requests r
           where r.table_id = ds.table_id and r.created_at >= ds.seated_at)
          + make_interval(mins => v_quiet) <= v_now
    for update of ds
  loop
    update public.dining_sessions
       set status = 'ended_by_system', ended_at = v_now
     where session_id = s.session_id;
    perform public.log_activity('auto_end', 'dining_session', s.session_id,
      jsonb_build_object('table_number', s.table_number, 'guest_name', s.guest_name,
                         'quiet_minutes', v_quiet), 'system');
    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

-- Every day: phone numbers of bookings older than contact_retention_days are removed
-- (0 = switched off).
create or replace function public.purge_old_contacts()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_days  integer := public.setting_int('contact_retention_days', 60);
  v_count integer;
begin
  if v_days <= 0 then
    return 0;
  end if;

  update public.reservations
     set contact_number = null, contact_removed_at = now()
   where contact_number is not null
     and reservation_date < public.local_now()::date - v_days;
  get diagnostics v_count = row_count;
  return v_count;
end $$;


-- =====================================================================
-- 12. ROW LEVEL SECURITY
-- No policy for anon = visitors without a login cannot read or write any table.
-- (select ...) around the helper makes Postgres evaluate it once per query.
-- =====================================================================

alter table public.users             enable row level security;
alter table public.restaurant_tables enable row level security;
alter table public.menu_items        enable row level security;
alter table public.menu_categories   enable row level security;
-- table_presence and blocked_devices get no policy: only the functions read and write them.
alter table public.table_presence    enable row level security;
alter table public.blocked_devices   enable row level security;
alter table public.reservations      enable row level security;
alter table public.dining_sessions   enable row level security;
alter table public.refill_requests   enable row level security;
alter table public.request_items     enable row level security;
alter table public.settings          enable row level security;
alter table public.activity_logs     enable row level security;

-- users: everyone sees their own row; admins see and manage all.
create policy users_select_self on public.users
  for select to authenticated using (user_id = auth.uid());
create policy users_select_admin on public.users
  for select to authenticated using ((select public.current_user_role()) = 'admin');
create policy users_write_admin on public.users
  for all to authenticated
  using      ((select public.current_user_role()) = 'admin')
  with check ((select public.current_user_role()) = 'admin');

-- restaurant_tables and menu_items: any active staff reads; admins write.
create policy rt_select_staff on public.restaurant_tables
  for select to authenticated using ((select public.current_user_role()) is not null);
create policy rt_write_admin on public.restaurant_tables
  for all to authenticated
  using      ((select public.current_user_role()) = 'admin')
  with check ((select public.current_user_role()) = 'admin');

create policy mi_select_staff on public.menu_items
  for select to authenticated using ((select public.current_user_role()) is not null);
create policy mi_write_admin on public.menu_items
  for all to authenticated
  using      ((select public.current_user_role()) = 'admin')
  with check ((select public.current_user_role()) = 'admin');

create policy mc_select_staff on public.menu_categories
  for select to authenticated using ((select public.current_user_role()) is not null);
create policy mc_write_admin on public.menu_categories
  for all to authenticated
  using      ((select public.current_user_role()) = 'admin')
  with check ((select public.current_user_role()) = 'admin');

-- settings: staff read, admins update.
create policy settings_select_staff on public.settings
  for select to authenticated using ((select public.current_user_role()) is not null);
create policy settings_update_admin on public.settings
  for update to authenticated
  using      ((select public.current_user_role()) = 'admin')
  with check ((select public.current_user_role()) = 'admin');

-- Operational tables: staff read only. All writes go through the functions above.
create policy res_select_staff on public.reservations
  for select to authenticated using ((select public.current_user_role()) is not null);
create policy ds_select_staff on public.dining_sessions
  for select to authenticated using ((select public.current_user_role()) is not null);
create policy rr_select_staff on public.refill_requests
  for select to authenticated using ((select public.current_user_role()) is not null);
create policy ri_select_staff on public.request_items
  for select to authenticated using ((select public.current_user_role()) is not null);

-- activity log: admins read only.
create policy al_select_admin on public.activity_logs
  for select to authenticated using ((select public.current_user_role()) = 'admin');


-- =====================================================================
-- 13. PERMISSIONS
-- Start from nothing, then grant only what each side needs. Column lists keep direct edits to
-- the columns a screen really edits: nobody can write held_by_hand, a request's status or an
-- account's username except through the functions and the manage-staff Edge Function.
-- =====================================================================

grant usage on schema public to anon, authenticated;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;  -- includes the view tables_now

grant update (role, status) on public.users to authenticated;
grant insert (table_number, capacity, is_active),
      update (table_number, capacity, is_active, qr_token) on public.restaurant_tables to authenticated;
grant insert (item_name, category, is_available, photo_url),
      update (item_name, category, is_available, photo_url),
      delete on public.menu_items to authenticated;
grant update (setting_value) on public.settings to authenticated;
grant update (label), delete on public.menu_categories to authenticated;
revoke select on public.table_presence, public.blocked_devices from authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;

-- guests (no login). Logged-in users may call them too, which helps when testing.
grant execute on function
  public.get_public_info(),
  public.get_menu(uuid),
  public.report_presence(uuid, uuid),
  public.leave_presence(uuid, uuid),
  public.submit_refill_request(uuid, text, jsonb, uuid),
  public.get_table_requests(uuid),
  public.get_open_slots(date, integer),
  public.submit_reservation(text, text, integer, date, time),
  public.get_reservation(text, text),
  public.cancel_reservation(text, text)
to anon, authenticated;

-- logged-in users (each function checks the role again inside). local_now and
-- current_user_role are read by the view tables_now and by the RLS policies.
grant execute on function
  public.local_now(),
  public.current_user_role(),
  public.approve_reservation(bigint, bigint),
  public.decline_reservation(bigint, text),
  public.staff_cancel_reservation(bigint, text),
  public.confirm_arrival(text, bigint),
  public.record_walkin(text, integer, bigint),
  public.end_session(bigint),
  public.set_table_status(bigint, text),
  public.set_dish_availability(bigint, boolean),
  public.get_table_presence(),
  public.reject_presence(bigint),
  public.unblock_devices(bigint[]),
  public.get_blocked_devices(),
  public.add_menu_category(text),
  public.advance_refill_request(bigint, text),
  public.reject_refill_request(bigint),
  public.log_import(text, integer, integer, integer),
  public.log_own_password_change(),
  public.get_report(date, date)
to authenticated;


-- =====================================================================
-- 14. REALTIME AND SCHEDULE
-- =====================================================================

do $$
declare
  t text;
begin
  foreach t in array array['refill_requests', 'reservations', 'dining_sessions',
                           'restaurant_tables', 'menu_items', 'menu_categories'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then
      null; -- already added
    end;
  end loop;
end $$;

-- Running this file again replaces the jobs of the same name.
select cron.schedule('release-late-reservations', '* * * * *',
                     $$ select public.release_late_reservations(); $$);
select cron.schedule('release-finished-tables', '* * * * *',
                     $$ select public.release_finished_tables(); $$);
-- 3:15 AM Philippine time (19:15 UTC)
select cron.schedule('purge-old-contacts', '15 19 * * *',
                     $$ select public.purge_old_contacts(); $$);


-- =====================================================================
-- 15. SETTINGS (the app needs every row; admins change the values in Settings)
-- =====================================================================

insert into public.settings (setting_key, setting_value) values
  ('arrival_grace_minutes',    '15'),
  ('slot_length_minutes',      '90'),
  ('auto_release_minutes',     '20'),
  ('opening_time',             '11:00'),
  ('closing_time',             '23:00'),
  ('max_pending_reservations', '40'),
  ('contact_retention_days',   '60'),
  ('orders_need_seated_table', 'off'),
  ('contact_phone',            ''),
  ('contact_facebook',         '')
on conflict (setting_key) do nothing;

-- The starting menu categories. Managers rename them and add more on the Menu screen.
insert into public.menu_categories (category_key, label, sort_order) values
  ('meats',  'Meats',   1),
  ('sides',  'Sides',   2),
  ('drinks', 'Drinks',  3),
  ('add-on', 'Add-ons', 4)
on conflict (category_key) do nothing;

-- Dish photos: anyone can view them, only managers can upload or delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dish-photos', 'dish-photos', true, 524288, array['image/jpeg'])
on conflict (id) do nothing;
drop policy if exists dish_photos_admin on storage.objects;
create policy dish_photos_admin on storage.objects
  for all to authenticated
  using      (bucket_id = 'dish-photos' and (select public.current_user_role()) = 'admin')
  with check (bucket_id = 'dish-photos' and (select public.current_user_role()) = 'admin');

-- Make the API see the tables and functions straight away.
notify pgrst, 'reload schema';

-- Checks:
--   select * from cron.job;                                   three jobs
--   select * from cron.job_run_details order by start_time desc limit 5;
--   select * from public.tables_now order by table_number;   needs a login, or the SQL editor
