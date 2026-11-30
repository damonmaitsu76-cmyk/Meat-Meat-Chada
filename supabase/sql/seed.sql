-- =====================================================================
-- MEAT ME AT CHADA - starter data
-- Run after supabase/sql/schema.sql. Safe to run again (it skips rows that exist).
--
-- The tables and dishes are a STARTING POINT for testing. Replace them with the real ones on
-- the Tables & QR and Menu screens, or through the CSV import. The dish list is what Philippine
-- unli-samgyupsal places commonly serve, not Chada's own menu.
-- Settings are not here: schema.sql creates them, because the app needs every row.
-- =====================================================================

-- Sample tables (QR codes are made automatically)
insert into public.restaurant_tables (table_number, capacity) values
  (1, 2), (2, 2), (3, 4), (4, 4), (5, 4), (6, 6), (7, 6), (8, 8)
on conflict do nothing;

-- Sample dishes
insert into public.menu_items (item_name, category) values
  ('Pork Belly',                      'meats'),
  ('Marinated Pork',                  'meats'),
  ('Beef Slices',                     'meats'),
  ('Chicken',                         'meats'),
  ('Shrimp',                          'meats'),
  ('Lettuce',                         'sides'),
  ('Kimchi',                          'sides'),
  ('Garlic',                          'sides'),
  ('Steamed Egg',                     'sides'),
  ('Rice',                            'sides'),
  ('Iced Tea',                        'drinks'),
  ('Soda',                            'drinks')
on conflict do nothing;

insert into public.menu_items (item_name, category) values
  -- Meats: pork -------------------------------------------------------
  ('Daepae (Thin Pork Belly)',        'meats'),
  ('Buljib (Honeycomb Pork Belly)',   'meats'),
  ('Gochujang Pork Belly',            'meats'),
  ('Garlic Pork Belly',               'meats'),
  ('Black Pepper Pork Belly',         'meats'),
  ('Spicy Pork Bulgogi',              'meats'),
  ('Pork Galbi',                      'meats'),
  ('Pork Enoki Wrap',                 'meats'),
  -- Meats: beef -------------------------------------------------------
  ('Beef Bulgogi',                    'meats'),
  ('Spicy Beef Bulgogi',              'meats'),
  ('Woo Samgyup (Beef Short Plate)',  'meats'),
  ('Beef Brisket',                    'meats'),
  -- Meats: chicken ----------------------------------------------------
  ('Honey Galbi Chicken',             'meats'),
  ('Gochujang Chicken',               'meats'),
  ('Salt-Grilled Chicken',            'meats'),

  -- Sides: sauces ----------------------------------------------------
  ('Ssamjang Sauce',                  'sides'),
  ('Gochujang Sauce',                 'sides'),
  ('Sesame Oil',                      'sides'),
  -- Sides: banchan ----------------------------------------------------
  ('Japchae',                         'sides'),
  ('Fishcake',                        'sides'),
  ('Potato Marbles',                  'sides'),
  ('Buttered Corn',                   'sides'),
  ('Pickled Radish',                  'sides'),
  ('Pickled Onion',                   'sides'),
  ('Bean Sprouts',                    'sides'),
  ('Dilis (Anchovies)',               'sides'),
  ('Sauteed Sayote',                  'sides'),

  -- Drinks ------------------------------------------------------------
  ('Bottled Water',                   'drinks'),
  ('Lemon Iced Tea',                  'drinks'),
  ('Blue Lemonade',                   'drinks'),
  ('Pineapple Juice',                 'drinks'),
  ('Yakult',                          'drinks'),
  ('Milkis',                          'drinks'),
  ('Chilsung Cider',                  'drinks'),
  ('Barley Tea',                      'drinks'),
  ('Soju',                            'drinks'),
  ('Makgeolli',                       'drinks'),
  ('San Miguel Pale Pilsen',          'drinks'),
  ('San Miguel Light',                'drinks'),

  -- Add-ons: extras ordered on top of the unlimited grill -------------
  ('Cheese Sauce',                    'add-on'),
  ('Boiled Egg',                      'add-on'),
  ('Roasted Seaweed',                 'add-on'),
  ('Ramyun',                          'add-on'),
  ('Cheese Ramyun',                   'add-on'),
  ('Tteokbokki (Rice Cakes)',         'add-on'),
  ('Cheesy Tteokbokki',               'add-on'),
  ('Rabokki (Ramyun + Rice Cakes)',   'add-on'),
  ('Kimchi Fried Rice',               'add-on'),
  ('Bibimbap',                        'add-on'),
  ('Kimchi Jjigae (Kimchi Stew)',     'add-on'),
  ('Kimchi Jeon (Kimchi Pancake)',    'add-on'),
  ('Mandu (Dumplings)',               'add-on'),
  ('Korean Fried Chicken',            'add-on')
on conflict do nothing;

-- =====================================================================
-- FIRST LOGIN ACCOUNT
-- Supabase Auth needs an email, so the app logs people in as <username>@chada.app (the login
-- screen adds "@chada.app" itself).
--
-- STEP 1: Supabase dashboard > Authentication > Users > Add user > "Create new user".
--         Tick "Auto Confirm User" and create:   admin@chada.app   (any password)
-- STEP 2: Run this file (or just the block below). admin@, owner@ and manager@ become admin
--         accounts, any other @chada.app login becomes staff.
-- Every later account is created on the Staff accounts screen, so this is needed once.
-- Usernames must be 3-30 lowercase letters, numbers, dots, dashes or underscores; logins
-- whose name does not fit are skipped.
-- =====================================================================
insert into public.users (user_id, username, role)
select id,
       split_part(email, '@', 1),
       case when split_part(email, '@', 1) in ('admin', 'owner', 'manager')
            then 'admin' else 'staff' end
from auth.users
where email like '%@chada.app'
  and split_part(email, '@', 1) ~ '^[a-z0-9._-]{3,30}$'
on conflict (user_id) do nothing;

-- Other managers: after a reset every other account comes back as staff. Promote each one again,
-- either on the Staff accounts screen (Change role) or here, for example:
--   update public.users set role = 'admin' where username = 'staff1';

-- Checks:
--   select category, count(*) from public.menu_items group by category order by category;
--   select username, role, status from public.users order by username;
