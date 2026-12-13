-- Run ONCE. DELETES every other dish and category. Past requests keep their dish names.
begin;
insert into public.menu_categories (category_key, label, sort_order)
values ('requests', 'Requests', 1) on conflict (category_key) do nothing;
insert into public.menu_items (item_name, category) values
  ('Lettuce', 'requests'), ('Shrimp', 'requests'), ('Gulaman', 'requests'), ('Buldak', 'requests'),
  ('Can beer', 'requests'), ('Soft drinks', 'requests'), ('Soju', 'requests')
on conflict do nothing;
delete from public.menu_items where category <> 'requests';
delete from public.menu_categories where category_key <> 'requests';
commit;
