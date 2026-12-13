-- Optional dish photos. Keeps all data. Run BEFORE deploying the matching app.
alter table public.menu_items add column if not exists photo_url text;
grant insert (photo_url), update (photo_url) on public.menu_items to authenticated;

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
    'can_order', v_seated or coalesce(public.get_setting('orders_need_seated_table'), 'off') <> 'on',
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('key', category_key, 'label', label) order by sort_order, label)
      from public.menu_categories), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('item_id', item_id, 'item_name', item_name,
               'category', category, 'is_available', is_available, 'photo_url', photo_url)
             order by item_name)
      from public.menu_items), '[]'::jsonb)
  );
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dish-photos', 'dish-photos', true, 524288, array['image/jpeg'])
on conflict (id) do nothing;
drop policy if exists dish_photos_admin on storage.objects;
create policy dish_photos_admin on storage.objects
  for all to authenticated
  using      (bucket_id = 'dish-photos' and (select public.current_user_role()) = 'admin')
  with check (bucket_id = 'dish-photos' and (select public.current_user_role()) = 'admin');

notify pgrst, 'reload schema';
