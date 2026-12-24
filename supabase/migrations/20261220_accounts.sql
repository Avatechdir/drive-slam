-- Аккаунты Car Duel: профиль, кошелёк с покупками, лестница гонщиков, серия «всё или ничего», история матчей.
-- Применяется вставкой целиком в SQL Editor на supabase.com и кнопкой Run.
-- Скрипт можно запускать повторно: он доводит базу до текущей версии, ничего не теряя.
--
-- Защита: в каждой таблице включён RLS, игрок видит только свои строки.
-- Монеты и покупки клиент напрямую не меняет: только через функции ниже,
-- которые сами считают награду и проверяют цену. Цены живут в таблице items.

-- ——— Каталог: машинки, цвета кузова, раскраски, цвета-трофеи лестницы (не продаются) ———
create table if not exists public.items (
  id    text primary key,
  kind  text not null,
  price integer not null check (price >= 0)
);
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check check (kind in ('car', 'color', 'paint', 'trophy'));
alter table public.items enable row level security;
drop policy if exists "items: читают все" on public.items;
create policy "items: читают все" on public.items for select to anon, authenticated using (true);

delete from public.items where id in ('checker', 'lightning', 'shark'); -- имена из первой версии
insert into public.items (id, kind, price) values
  ('zhuk', 'car', 0), ('utyug', 'car', 300), ('blokha', 'car', 300), ('taksa', 'car', 500), ('bizon', 'car', 800),
  ('green', 'color', 100), ('yellow', 'color', 100), ('orange', 'color', 100), ('purple', 'color', 100),
  ('pink', 'color', 100), ('teal', 'color', 100), ('black', 'color', 100), ('white', 'color', 100),
  ('stripes', 'paint', 150), ('check', 'paint', 200), ('bolt', 'paint', 300), ('fire', 'paint', 400),
  ('t-mint', 'trophy', 0), ('t-caramel', 'trophy', 0), ('t-lavender', 'trophy', 0), ('t-bordeaux', 'trophy', 0),
  ('t-copper', 'trophy', 0), ('t-lime', 'trophy', 0), ('t-granite', 'trophy', 0), ('t-gold', 'trophy', 0),
  ('t-raspberry', 'trophy', 0), ('t-chrome', 'trophy', 0)
on conflict (id) do update set kind = excluded.kind, price = excluded.price;

-- Лестница: 10 гонщиков (src/sim/racers.ts). Приз за первую победу и цвет-трофей; уровень — для множителя награды.
-- Те же числа у гостя: LADDER в src/game/account.ts.
create or replace function public.ladder_racer(i int, out level text, out prize int, out trophy text)
language sql immutable set search_path = '' as $$
  select case when i < 3 then 'easy' when i < 6 then 'medium' else 'hard' end,
         100 + 50 * i,
         (array['t-mint', 't-caramel', 't-lavender', 't-bordeaux', 't-copper', 't-lime', 't-granite', 't-gold', 't-raspberry', 't-chrome'])[i + 1]
$$;

-- ——— Профиль: имя игрока, уникально без учёта регистра ———
create table if not exists public.profiles (
  id         uuid primary key references auth.users on delete cascade,
  username   text not null check (char_length(username) between 3 and 16),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_key on public.profiles (lower(username));
alter table public.profiles enable row level security;
drop policy if exists "profiles: свой" on public.profiles;
create policy "profiles: свой" on public.profiles for select to authenticated using (id = (select auth.uid()));

-- ——— Кошелёк, покупки, лестница, серия ———
-- car/color/paint — что сейчас надето (null = цвет команды / родная раскраска).
-- Серия: streak_wins побед подряд, streak_sum — их награды; банк = streak_sum × 2^(streak_wins − 1).
-- streak_open = игрок выбрал «рискнуть» и банк ждёт следующего матча с ботом или гонщиком.
create table if not exists public.progress (
  user_id         uuid primary key references auth.users on delete cascade,
  coins           integer not null default 300 check (coins >= 0),
  owned           text[]  not null default '{zhuk}',
  car             text    not null default 'zhuk',
  color           text,
  paint           text,
  last_bonus_day  date,
  guest_claimed   boolean not null default false,
  updated_at      timestamptz not null default now()
);
-- Стартовая сумма нового игрока; у гостя — START_COINS в src/game/account.ts.
alter table public.progress alter column coins set default 300;
alter table public.progress add column if not exists ladder integer not null default 0; -- сколько гонщиков побеждено
alter table public.progress add column if not exists streak_wins integer not null default 0;
alter table public.progress add column if not exists streak_sum integer not null default 0;
alter table public.progress add column if not exists streak_open boolean not null default false;
alter table public.progress enable row level security;
drop policy if exists "progress: свой" on public.progress;
create policy "progress: свой" on public.progress for select to authenticated using (user_id = (select auth.uid()));

-- ——— История матчей. won = null для игры вдвоём на одном экране ———
create table if not exists public.matches (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users on delete cascade,
  mode        text not null,
  bot_level   text check (bot_level in ('easy', 'medium', 'hard')),
  arena       text,
  my_score    smallint not null check (my_score between 0 and 5),
  their_score smallint not null check (their_score between 0 and 5),
  won         boolean,
  coins       integer not null default 0,
  played_at   timestamptz not null default now()
);
alter table public.matches add column if not exists racer integer;
alter table public.matches drop constraint if exists matches_mode_check;
alter table public.matches add constraint matches_mode_check check (mode in ('bot', 'pvp', 'ladder', 'under')); -- 'under' — подполье Drive Slam
create index if not exists matches_user_time on public.matches (user_id, played_at desc);
alter table public.matches enable row level security;
drop policy if exists "matches: свои" on public.matches;
create policy "matches: свои" on public.matches for select to authenticated using (user_id = (select auth.uid()));

-- Чтение таблиц через API (строки всё равно ограничены политиками выше).
grant select on public.items to anon, authenticated;
grant select on public.profiles, public.progress, public.matches to authenticated;

-- ——— Новый пользователь: профиль с именем из регистрации и кошелёк со стартовой суммой ———
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username) values (new.id, coalesce(new.raw_user_meta_data ->> 'username', 'player'));
  insert into public.progress (user_id) values (new.id);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
-- Игроки, зарегистрированные до этого скрипта, получают профиль и кошелёк сейчас.
insert into public.profiles (id, username)
  select id, coalesce(raw_user_meta_data ->> 'username', 'player-' || left(id::text, 6)) from auth.users on conflict do nothing;
insert into public.progress (user_id) select id from auth.users on conflict do nothing;

-- ——— Серия «всё или ничего» ———
-- Забрать банк в кошелёк. Возвращает, сколько зачислено.
create or replace function public.streak_take() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  bank integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select streak_sum * (1 << greatest(streak_wins - 1, 0)) into bank from public.progress where user_id = uid and streak_wins > 0 for update;
  if bank is null then return 0; end if;
  update public.progress set coins = coins + bank, streak_wins = 0, streak_sum = 0, streak_open = false, updated_at = now()
    where user_id = uid;
  return bank;
end $$;

-- Рискнуть: банк ждёт следующего матча с ботом. Можно после 1–3 побед подряд (после 4-й банк ×8 зачисляется сам).
create or replace function public.streak_risk() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update public.progress set streak_open = true, updated_at = now()
    where user_id = auth.uid() and streak_wins between 1 and 3 and not streak_open;
end $$;

-- ——— Итог матча ———
-- Награда (те же правила, что у гостя в src/game/account.ts):
--   с ботом и на лестнице: раунд +10, победа в матче +50, за проигранный матч бонуса нет;
--   Лёгкий ×0,5, Средний ×1, Сложный ×1,5; первый матч дня с наградой ×2;
--   вдвоём на одном экране: +30 за матч. Матч чаще раза в 20 секунд не награждается.
-- С ботом и на лестнице победа кладёт награду за матч в банк серии (приз лестницы идёт сразу в кошелёк), а не в кошелёк; проигрыш в открытой серии сжигает банк.
-- На лестнице первая победа над очередным гонщиком даёт приз и цвет-трофей и открывает следующего.
-- Нерешённый банк (победа без «забрать» и без «рискнуть») зачисляется перед следующим матчем.
-- Ответ: coins — зачислено сейчас, reward — награда за матч, bank и wins — банк серии,
-- burned — сгоревший банк, prize и trophy — приз лестницы.
drop function if exists public.record_match(text, text, text, int, int);
create or replace function public.record_match(p_mode text, p_level text, p_arena text, p_my int, p_their int, p_racer int default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pr public.progress;
  won boolean;
  lvl text := p_level;
  reward numeric := 0;
  bonus boolean := false;
  credited integer := 0;
  burned integer := 0;
  prize integer := 0;
  trophy text;
  r record;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_mode not in ('bot', 'pvp', 'ladder') or p_my not between 0 and 5 or p_their not between 0 and 5 then
    raise exception 'bad match';
  end if;
  select * into pr from public.progress where user_id = uid for update;
  if p_mode = 'ladder' then
    if p_racer is null or p_racer not between 0 and 9 or p_racer > pr.ladder then raise exception 'racer locked'; end if;
    r := public.ladder_racer(p_racer);
    lvl := r.level;
  end if;

  -- Нерешённый банк прошлой серии — в кошелёк.
  if pr.streak_wins > 0 and not pr.streak_open then
    credited := pr.streak_sum * (1 << (pr.streak_wins - 1));
    pr.streak_wins := 0;
    pr.streak_sum := 0;
  end if;

  won := case when p_mode = 'pvp' then null else p_my > p_their end;
  if p_mode = 'pvp' then
    reward := 30;
  else
    reward := (p_my * 10 + case when won then 50 else 0 end) * case lvl when 'easy' then 0.5 when 'hard' then 1.5 else 1 end;
    if reward > 0 and pr.last_bonus_day is distinct from current_date then
      reward := reward * 2;
      bonus := true;
    end if;
  end if;
  if exists (select 1 from public.matches where user_id = uid and played_at > now() - interval '20 seconds') then
    reward := 0;
    bonus := false;
  end if;
  reward := round(reward);

  if p_mode in ('bot', 'ladder') and won then
    if not pr.streak_open then pr.streak_wins := 0; pr.streak_sum := 0; end if;
    pr.streak_wins := pr.streak_wins + 1;
    pr.streak_sum := pr.streak_sum + reward::int;
    pr.streak_open := false;
    if pr.streak_wins >= 4 then -- ×8 — потолок, банк зачисляется сам
      credited := credited + pr.streak_sum * 8;
      pr.streak_wins := 0;
      pr.streak_sum := 0;
    end if;
  elsif p_mode in ('bot', 'ladder') then
    if pr.streak_open then burned := pr.streak_sum * (1 << (pr.streak_wins - 1)); end if;
    pr.streak_wins := 0;
    pr.streak_sum := 0;
    pr.streak_open := false;
    credited := credited + reward::int;
  else
    credited := credited + reward::int;
  end if;

  if p_mode = 'ladder' and won and p_racer = pr.ladder then
    prize := r.prize;
    trophy := r.trophy;
    credited := credited + prize;
    pr.ladder := pr.ladder + 1;
    if not (trophy = any(pr.owned)) then pr.owned := array_append(pr.owned, trophy); end if;
  end if;

  insert into public.matches (user_id, mode, bot_level, arena, my_score, their_score, won, coins, racer)
    values (uid, p_mode, case when p_mode <> 'pvp' then lvl end, p_arena, p_my, p_their, won, reward::int, p_racer);
  update public.progress set coins = coins + credited, owned = pr.owned, ladder = pr.ladder,
      streak_wins = pr.streak_wins, streak_sum = pr.streak_sum, streak_open = pr.streak_open,
      last_bonus_day = case when bonus then current_date else last_bonus_day end, updated_at = now()
    where user_id = uid;
  return jsonb_build_object('coins', credited, 'reward', reward::int, 'bank', pr.streak_sum * (1 << greatest(pr.streak_wins - 1, 0)),
    'wins', pr.streak_wins, 'burned', burned, 'prize', prize, 'trophy', trophy);
end $$;

-- ——— Покупка: хватает монет, вещь продаётся и ещё не куплена ———
create or replace function public.buy_item(p_item text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cost integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select price into cost from public.items where id = p_item and kind <> 'trophy';
  if cost is null then raise exception 'not for sale'; end if;
  update public.progress set coins = coins - cost, owned = array_append(owned, p_item), updated_at = now()
    where user_id = uid and coins >= cost and not (p_item = any(owned));
  if not found then raise exception 'not enough coins or already owned'; end if;
end $$;

-- ——— Выбор машинки, цвета и раскраски из своего (null = цвет команды / родная раскраска) ———
create or replace function public.equip(p_car text, p_color text, p_paint text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  update public.progress set car = p_car, color = p_color, paint = p_paint, updated_at = now()
    where user_id = uid and p_car = any(owned)
      and (p_color is null or p_color = any(owned)) and (p_paint is null or p_paint = any(owned));
  if not found then raise exception 'not owned'; end if;
end $$;

-- ——— Перенос гостевого прогресса сразу после регистрации, один раз на аккаунт ———
-- Монеты гостя заменяют стартовую сумму аккаунта (в них она уже есть), не больше 20 000;
-- вещи — только существующие; лестница — не дальше 10; матчи идут в историю без награды.
drop function if exists public.claim_guest(int, text[], text, text, text, jsonb);
create or replace function public.claim_guest(p_coins int, p_owned text[], p_car text, p_color text, p_paint text, p_matches jsonb, p_ladder int default 0)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  m jsonb;
begin
  if uid is null then raise exception 'not signed in'; end if;
  update public.progress set
      coins = least(greatest(coalesce(p_coins, 0), 0), 20000),
      owned = array(select distinct unnest(owned || coalesce(p_owned, '{}')) intersect select id from public.items),
      ladder = least(greatest(coalesce(p_ladder, 0), 0), 10),
      guest_claimed = true, updated_at = now()
    where user_id = uid and not guest_claimed;
  if not found then return; end if;
  update public.progress set
      car = case when p_car = any(owned) then p_car else car end,
      color = case when p_color = any(owned) then p_color else null end,
      paint = case when p_paint = any(owned) then p_paint else null end
    where user_id = uid;
  for m in select * from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) limit 500 loop
    begin
      insert into public.matches (user_id, mode, bot_level, arena, my_score, their_score, won, coins, racer, played_at)
      values (uid, m ->> 'mode', m ->> 'level', m ->> 'arena', (m ->> 'my')::smallint, (m ->> 'their')::smallint,
        (m ->> 'won')::boolean, 0, (m ->> 'racer')::int, coalesce((m ->> 'at')::timestamptz, now()));
    exception when others then null; -- испорченную запись гостя пропускаем
    end;
  end loop;
end $$;

-- Функции доступны только вошедшим игрокам.
revoke execute on function public.record_match, public.buy_item, public.equip, public.claim_guest, public.streak_take, public.streak_risk from public, anon;
grant execute on function public.record_match, public.buy_item, public.equip, public.claim_guest, public.streak_take, public.streak_risk to authenticated;
revoke execute on function public.handle_new_user from public, anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Drive Slam (avatechdir.github.io/drive-slam/). База общая со старым Car Duel (avatechdir.github.io/car-duel/):
-- аккаунты те же, а кошелёк, вещи, карьера и подполье у Drive Slam свои — таблица ds_progress и функции ds_*.
-- Всё, что выше, — скрипт старой игры без изменений: старый сайт продолжает работать на progress и своих функциях.
-- Строка ds_progress появляется при первом обращении из Drive Slam копией из progress (монеты, вещи, этапы
-- + машинки за пройденные этапы; уже купленная машинка за этап возвращается её ценой). Дальше игры живут раздельно.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════

-- ——— Каталог Drive Slam: машинки (не продаются — их открывает карьера), цвета, скины, трофеи, заслуженные ———
create table if not exists public.ds_items (
  id         text primary key,
  kind       text not null check (kind in ('car', 'color', 'paint', 'trophy', 'earned')),
  price      integer not null check (price >= 0),
  need_stage integer, -- скин продаётся, когда пройдено больше этапов тура
  need_under text     -- скин продаётся после первой победы в подполье: точка или 'any'
);
alter table public.ds_items enable row level security;
drop policy if exists "ds_items: читают все" on public.ds_items;
create policy "ds_items: читают все" on public.ds_items for select to anon, authenticated using (true);
insert into public.ds_items (id, kind, price, need_stage, need_under) values
  ('zhuk', 'car', 0, null, null), ('blokha', 'car', 300, null, null), ('utyug', 'car', 300, null, null), ('taksa', 'car', 500, null, null), ('bizon', 'car', 800, null, null),
  ('green', 'color', 100, null, null), ('yellow', 'color', 100, null, null), ('orange', 'color', 100, null, null), ('purple', 'color', 100, null, null),
  ('pink', 'color', 100, null, null), ('teal', 'color', 100, null, null), ('black', 'color', 100, null, null), ('white', 'color', 100, null, null),
  ('stripes', 'paint', 150, null, null), ('check', 'paint', 200, null, null), ('bolt', 'paint', 300, null, null), ('fire', 'paint', 400, null, null),
  ('retro', 'paint', 500, null, null), ('hex', 'paint', 600, null, null), ('splash', 'paint', 700, null, null), ('shards', 'paint', 900, null, null), ('champion', 'paint', 1200, null, null),
  -- Скины стран (docs/skins.md)
  ('wave', 'paint', 600, 0, null), ('lava', 'paint', 700, 1, null), ('toucan', 'paint', 700, 2, null), ('reef', 'paint', 800, 3, null), ('frost', 'paint', 900, 4, null),
  ('deco', 'paint', 1000, 5, null), ('tulip', 'paint', 1000, 6, null), ('sweater', 'paint', 1200, 7, null), ('dunes', 'paint', 1400, 8, null), ('stadium', 'paint', 1800, 9, null),
  ('lotus', 'paint', 1500, null, 'docks'), ('tile', 'paint', 1500, null, 'site'), ('graffiti', 'paint', 900, null, 'any'),
  -- Заслуженные: не продаются, выдаёт сервер
  ('debut', 'earned', 0, null, null), ('zero', 'earned', 0, null, null), ('veteran', 'earned', 0, null, null), ('oldschool', 'earned', 0, null, null), ('passport', 'earned', 0, null, null),
  ('pennant', 'earned', 0, null, null), ('predator', 'earned', 0, null, null), ('comet', 'earned', 0, null, null), ('aurora', 'earned', 0, null, null), ('neon', 'earned', 0, null, null), ('jackpot', 'earned', 0, null, null),
  ('t-mint', 'trophy', 0, null, null), ('t-caramel', 'trophy', 0, null, null), ('t-lavender', 'trophy', 0, null, null), ('t-bordeaux', 'trophy', 0, null, null),
  ('t-copper', 'trophy', 0, null, null), ('t-lime', 'trophy', 0, null, null), ('t-granite', 'trophy', 0, null, null), ('t-gold', 'trophy', 0, null, null),
  ('t-raspberry', 'trophy', 0, null, null), ('t-chrome', 'trophy', 0, null, null)
on conflict (id) do update set kind = excluded.kind, price = excluded.price, need_stage = excluded.need_stage, need_under = excluded.need_under;

-- Карьера: 10 этапов (src/sim/racers.ts). Приз, цвет-трофей, машинка этапа, флаг соперника; уровень — для множителя награды.
create or replace function public.ds_stage(i int, out level text, out prize int, out trophy text, out car text, out flag text)
language sql immutable set search_path = '' as $$
  select case when i < 3 then 'easy' when i < 6 then 'medium' else 'hard' end,
         100 + 50 * i,
         (array['t-mint', 't-caramel', 't-lavender', 't-bordeaux', 't-copper', 't-lime', 't-granite', 't-gold', 't-raspberry', 't-chrome'])[i + 1],
         (array[null, 'blokha', null, 'utyug', null, 'taksa', null, 'bizon', null, null])[i + 1],
         (array['JP', 'IS', 'PA', 'AU', 'RU', 'FR', 'NL', 'NO', 'NA', 'FR'])[i + 1]
$$;
-- Машинки, положенные тому, кто прошёл p_ladder этапов.
create or replace function public.ds_career_cars(p_ladder int) returns text[]
language sql immutable set search_path = '' as $$
  select array(select c from unnest(array['blokha', 'utyug', 'taksa', 'bizon']) with ordinality as t(c, n) where p_ladder >= 2 * n)
$$;
-- Подполье: 0 — порт (после этапа 2, ставка 50), 1 — доки (после 5, 100), 2 — стройка (после 8, 300).
create or replace function public.ds_spot(i int, out after int, out stake int, out spot text, out flag text)
language sql immutable set search_path = '' as $$
  select (array[2, 5, 8])[i + 1], (array[50, 100, 300])[i + 1], (array['port', 'docks', 'site'])[i + 1], (array['BR', 'IN', 'TR'])[i + 1]
$$;

-- ——— Кошелёк Drive Slam ———
create table if not exists public.ds_progress (
  user_id        uuid primary key references auth.users on delete cascade,
  coins          integer not null default 300 check (coins >= 0),
  owned          text[]  not null default '{zhuk}',
  car            text    not null default 'zhuk',
  color          text,
  paint          text,
  ladder         integer not null default 0,
  last_bonus_day date,
  guest_claimed  boolean not null default false,
  -- Подполье: точка серии (null — нет), побед подряд, идёт ли дуэль (начата и не закончена — проигрыш);
  -- счётчики для скинов «Неон» и «Куш»; точки, где была победа.
  under_spot     integer,
  under_wins     integer not null default 0,
  under_live     boolean not null default false,
  under_total    integer not null default 0,
  under_jackpots integer not null default 0,
  under_won      text[]  not null default '{}',
  -- Сетевая игра
  rating         integer not null default 1000,
  online_played  integer not null default 0,
  online_wins    integer not null default 0,
  updated_at     timestamptz not null default now()
);
alter table public.ds_progress enable row level security;
drop policy if exists "ds_progress: свой" on public.ds_progress;
create policy "ds_progress: свой" on public.ds_progress for select to authenticated using (user_id = (select auth.uid()));
grant select on public.ds_items to anon, authenticated;
grant select on public.ds_progress to authenticated;

-- История матчей общая: game отличает игры (старый сайт пишет 'car-duel' по умолчанию).
alter table public.matches add column if not exists game text not null default 'car-duel';
alter table public.matches add column if not exists car text;  -- на какой машинке играл (скин «Старая школа»)
alter table public.matches add column if not exists flag text; -- страна соперника (скин «Паспорт»)
alter table public.matches drop constraint if exists matches_mode_check;
alter table public.matches add constraint matches_mode_check check (mode in ('bot', 'pvp', 'ladder', 'under'));

-- Строка кошелька Drive Slam: при первом обращении — копия из progress старой игры.
create or replace function public.ds_row(uid uuid) returns public.ds_progress
language plpgsql security definer set search_path = '' as $$
declare
  d public.ds_progress;
  p public.progress;
begin
  select * into d from public.ds_progress where user_id = uid for update;
  if found then return d; end if;
  select * into p from public.progress where user_id = uid;
  insert into public.ds_progress (user_id, coins, owned, car, color, paint, ladder, guest_claimed, rating, online_played, online_wins)
    values (uid,
      coalesce(p.coins, 300) + (select coalesce(sum(i.price), 0) from public.ds_items i
        where i.id = any(public.ds_career_cars(coalesce(p.ladder, 0))) and i.id = any(coalesce(p.owned, '{zhuk}'))),
      coalesce(p.owned, '{zhuk}') || array(select c from unnest(public.ds_career_cars(coalesce(p.ladder, 0))) c where not (c = any(coalesce(p.owned, '{zhuk}')))),
      coalesce(p.car, 'zhuk'), p.color, p.paint, coalesce(p.ladder, 0), coalesce(p.guest_claimed, false),
      coalesce(p.rating, 1000), coalesce(p.online_played, 0), coalesce(p.online_wins, 0)) -- рейтинг сетевой игры до разделения шёл в progress
    on conflict (user_id) do nothing;
  select * into d from public.ds_progress where user_id = uid for update;
  return d;
end $$;

-- Заслуженные скины по истории матчей Drive Slam и счётчикам подполья. Возвращает новый owned.
-- Дебют — 10 побед, Ветеран — 100; Ноль — 5:0 на пяти разных этапах; Старая школа — все 10 этапов на Rookie (zhuk);
-- Паспорт — победы над соперниками из 10 стран; Неон — 10 побед в подполье; Куш — 5 сорванных банков ×8.
-- Вымпел, Хищник, Комета — за рейтинг в online_settle; Сияние — сезон (пока не выдаётся).
create or replace function public.ds_earned(uid uuid, pr public.ds_progress) returns text[]
language plpgsql stable set search_path = '' as $$
declare
  o text[] := pr.owned;
  wins int;
  add text[] := '{}';
begin
  select count(*) into wins from public.matches where user_id = uid and game = 'drive-slam' and won and mode <> 'pvp';
  if wins >= 10 then add := array_append(add, 'debut'); end if;
  if wins >= 100 then add := array_append(add, 'veteran'); end if;
  if (select count(distinct racer) from public.matches where user_id = uid and game = 'drive-slam' and mode = 'ladder' and my_score = 5 and their_score = 0) >= 5 then add := array_append(add, 'zero'); end if;
  if (select count(distinct racer) from public.matches where user_id = uid and game = 'drive-slam' and mode = 'ladder' and won and car = 'zhuk') >= 10 then add := array_append(add, 'oldschool'); end if;
  if (select count(distinct flag) from public.matches where user_id = uid and game = 'drive-slam' and won and flag is not null) >= 10 then add := array_append(add, 'passport'); end if;
  if pr.under_total >= 10 then add := array_append(add, 'neon'); end if;
  if pr.under_jackpots >= 5 then add := array_append(add, 'jackpot'); end if;
  return o || array(select x from unnest(add) x where not (x = any(o)));
end $$;

-- ——— Итог матча тура или игры вдвоём ———
-- Раунд +10, победа +50; Лёгкий ×0,5, Средний ×1, Сложный ×1,5; первый матч дня с наградой ×2; вдвоём +30.
-- Чаще раза в 20 секунд не награждается. Серии «всё или ничего» в туре нет: награда сразу в кошелёк.
-- Первая победа на очередном этапе: приз, цвет-трофей и машинка этапа (уже есть — её цена) и следующий этап.
create or replace function public.ds_record_match(p_mode text, p_level text, p_arena text, p_my int, p_their int, p_racer int default null, p_car text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pr public.ds_progress;
  won boolean;
  lvl text := p_level;
  reward numeric := 0;
  bonus boolean := false;
  credited integer := 0;
  prize integer := 0;
  trophy text;
  car_won text;
  car_refund integer := 0;
  was_owned text[];
  rflag text;
  r record;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_mode not in ('bot', 'pvp', 'ladder') or p_my not between 0 and 5 or p_their not between 0 and 5 then raise exception 'bad match'; end if;
  pr := public.ds_row(uid);
  was_owned := pr.owned;
  if p_mode = 'ladder' then
    if p_racer is null or p_racer not between 0 and 9 or p_racer > pr.ladder then raise exception 'racer locked'; end if;
    r := public.ds_stage(p_racer);
    lvl := r.level;
    rflag := r.flag;
  end if;
  won := case when p_mode = 'pvp' then null else p_my > p_their end;
  if p_mode = 'pvp' then
    reward := 30;
  else
    reward := (p_my * 10 + case when won then 50 else 0 end) * case lvl when 'easy' then 0.5 when 'hard' then 1.5 else 1 end;
    if reward > 0 and pr.last_bonus_day is distinct from current_date then
      reward := reward * 2;
      bonus := true;
    end if;
  end if;
  if exists (select 1 from public.matches where user_id = uid and played_at > now() - interval '20 seconds') then
    reward := 0;
    bonus := false;
  end if;
  reward := round(reward);
  credited := reward::int;
  if p_mode = 'ladder' and won and p_racer = pr.ladder then
    prize := r.prize;
    trophy := r.trophy;
    credited := credited + prize;
    pr.ladder := pr.ladder + 1;
    if not (trophy = any(pr.owned)) then pr.owned := array_append(pr.owned, trophy); end if;
    if r.car is not null then
      if r.car = any(pr.owned) then
        select price into car_refund from public.ds_items where id = r.car;
        credited := credited + coalesce(car_refund, 0);
      else
        car_won := r.car;
        pr.owned := array_append(pr.owned, r.car);
      end if;
    end if;
  end if;
  insert into public.matches (user_id, game, mode, bot_level, arena, my_score, their_score, won, coins, racer, car, flag)
    values (uid, 'drive-slam', p_mode, case when p_mode <> 'pvp' then lvl end, p_arena, p_my, p_their, won, reward::int, p_racer,
      case when p_car = any(pr.owned) then p_car end, rflag);
  pr.owned := public.ds_earned(uid, pr);
  update public.ds_progress set coins = coins + credited, owned = pr.owned, ladder = pr.ladder,
      last_bonus_day = case when bonus then current_date else last_bonus_day end, updated_at = now()
    where user_id = uid;
  return jsonb_build_object('coins', credited, 'reward', reward::int, 'bank', 0, 'wins', 0, 'burned', 0, 'prize', prize, 'trophy', trophy,
    'car', car_won, 'carRefund', coalesce(car_refund, 0), 'skins', array(select x from unnest(pr.owned) x where not (x = any(was_owned))));
end $$;

-- ——— Покупка: хватает денег, вещь продаётся этому игроку и ещё не куплена. Машинки не продаются ———
create or replace function public.ds_buy_item(p_item text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pr public.ds_progress;
  cost integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  pr := public.ds_row(uid);
  select price into cost from public.ds_items i where i.id = p_item and i.kind not in ('trophy', 'car', 'earned')
    and (i.need_stage is null or pr.ladder > i.need_stage)
    and (i.need_under is null or (case when i.need_under = 'any' then cardinality(pr.under_won) > 0 else i.need_under = any(pr.under_won) end));
  if cost is null then raise exception 'not for sale'; end if;
  update public.ds_progress set coins = coins - cost, owned = array_append(owned, p_item), updated_at = now()
    where user_id = uid and coins >= cost and not (p_item = any(owned));
  if not found then raise exception 'not enough coins or already owned'; end if;
end $$;

-- ——— Выбор машинки, цвета и раскраски из своего ———
create or replace function public.ds_equip(p_car text, p_color text, p_paint text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.ds_row(uid);
  update public.ds_progress set car = p_car, color = p_color, paint = p_paint, updated_at = now()
    where user_id = uid and p_car = any(owned)
      and (p_color is null or p_color = any(owned)) and (p_paint is null or p_paint = any(owned));
  if not found then raise exception 'not owned'; end if;
end $$;

-- ——— Перенос гостевого прогресса Drive Slam сразу после регистрации, один раз на аккаунт ———
-- Деньги гостя заменяют стартовую сумму (не больше 20 000); вещи — только существующие; этапы — не дальше 10,
-- машинки за пройденные этапы добавляются; машинки из списка гостя остаются (могли быть куплены до карьеры); счётчики подполья — гостя.
create or replace function public.ds_claim_guest(p_coins int, p_owned text[], p_car text, p_color text, p_paint text, p_matches jsonb,
  p_ladder int default 0, p_under jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  m jsonb;
  lad int := least(greatest(coalesce(p_ladder, 0), 0), 10);
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.ds_row(uid);
  update public.ds_progress set
      coins = least(greatest(coalesce(p_coins, 0), 0), 20000),
      owned = array(select distinct unnest(owned || coalesce(p_owned, '{}') || public.ds_career_cars(lad)) intersect select id from public.ds_items),
      ladder = lad,
      under_total = least(greatest(coalesce((p_under ->> 'total')::int, 0), 0), 10000),
      under_jackpots = least(greatest(coalesce((p_under ->> 'jackpots')::int, 0), 0), 1000),
      under_won = array(select x from jsonb_array_elements_text(coalesce(p_under -> 'won', '[]'::jsonb)) x where x in ('port', 'docks', 'site')),
      guest_claimed = true, updated_at = now()
    where user_id = uid and not guest_claimed;
  if not found then return; end if;
  update public.ds_progress set
      car = case when p_car = any(owned) then p_car else car end,
      color = case when p_color = any(owned) then p_color else null end,
      paint = case when p_paint = any(owned) then p_paint else null end
    where user_id = uid;
  for m in select * from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) limit 500 loop
    begin
      insert into public.matches (user_id, game, mode, bot_level, arena, my_score, their_score, won, coins, racer, car, flag, played_at)
      values (uid, 'drive-slam', m ->> 'mode', m ->> 'level', m ->> 'arena', (m ->> 'my')::smallint, (m ->> 'their')::smallint,
        (m ->> 'won')::boolean, 0, (m ->> 'racer')::int, m ->> 'car', m ->> 'flag', coalesce((m ->> 'at')::timestamptz, now()));
    exception when others then null; -- испорченную запись гостя пропускаем
    end;
  end loop;
end $$;

-- ——— Подполье: ночные дуэли на ставку (src/sim/underground.ts) ———
-- Ставку списывает сервер до дуэли. Победа: банк ставка × 2^побед; после третьей ×8 выплачивается сам.
-- Проигрыш, брошенная дуэль или обрыв связи — банк сгорает. Между дуэлями выбор «забрать или рискнуть» ждёт,
-- другую ночную дуэль до него не начать. Награды за раунды и бонуса дня в подполье нет.
create or replace function public.ds_under_enter(p_spot int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pr public.ds_progress;
  sp record;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_spot is null or p_spot not between 0 and 2 then raise exception 'bad spot'; end if;
  pr := public.ds_row(uid);
  sp := public.ds_spot(p_spot);
  if pr.ladder < sp.after then raise exception 'spot locked'; end if;
  if pr.under_spot is not null and pr.under_live then pr.under_spot := null; end if; -- брошенная дуэль: проигрыш, банк сгорел
  if pr.under_spot is not null then raise exception 'decide first'; end if;
  if pr.coins < sp.stake then raise exception 'not enough coins'; end if;
  update public.ds_progress set coins = coins - sp.stake, under_spot = p_spot, under_wins = 0, under_live = true, updated_at = now() where user_id = uid;
  return jsonb_build_object('coins', pr.coins - sp.stake, 'stake', sp.stake);
end $$;

create or replace function public.ds_under_next() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.ds_row(uid);
  update public.ds_progress set under_live = true, updated_at = now()
    where user_id = uid and under_spot is not null and not under_live and under_wins between 1 and 2;
  if not found then raise exception 'no bank'; end if;
  return jsonb_build_object('duel', (select under_wins from public.ds_progress where user_id = uid));
end $$;

create or replace function public.ds_under_result(p_my int, p_their int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pr public.ds_progress;
  sp record;
  won boolean;
  paid int := 0;
  burned int := 0;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_my not between 0 and 3 or p_their not between 0 and 3 or greatest(p_my, p_their) <> 3 or p_my = p_their then raise exception 'bad match'; end if;
  pr := public.ds_row(uid);
  if pr.under_spot is null or not pr.under_live then raise exception 'no duel'; end if;
  sp := public.ds_spot(pr.under_spot);
  won := p_my > p_their;
  insert into public.matches (user_id, game, mode, bot_level, arena, my_score, their_score, won, coins, racer, flag)
    values (uid, 'drive-slam', 'under', 'hard', null, p_my, p_their, won, 0, pr.under_spot * 3 + pr.under_wins, sp.flag);
  pr.under_live := false;
  if won then
    pr.under_wins := pr.under_wins + 1;
    pr.under_total := pr.under_total + 1;
    if not (sp.spot = any(pr.under_won)) then pr.under_won := array_append(pr.under_won, sp.spot); end if;
    if pr.under_wins >= 3 then
      paid := sp.stake * 8;
      pr.under_jackpots := pr.under_jackpots + 1;
      pr.under_spot := null; pr.under_wins := 0;
    end if;
  else
    burned := sp.stake * (1 << pr.under_wins);
    pr.under_spot := null; pr.under_wins := 0;
  end if;
  pr.owned := public.ds_earned(uid, pr);
  update public.ds_progress set coins = coins + paid, under_spot = pr.under_spot, under_wins = pr.under_wins, under_live = false,
      under_total = pr.under_total, under_jackpots = pr.under_jackpots, under_won = pr.under_won, owned = pr.owned, updated_at = now()
    where user_id = uid;
  return jsonb_build_object('won', won, 'wins', pr.under_wins, 'paid', paid, 'burned', burned,
    'bank', case when pr.under_spot is null then 0 else sp.stake * (1 << pr.under_wins) end);
end $$;

create or replace function public.ds_under_take() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pr public.ds_progress;
  bank int;
begin
  if uid is null then raise exception 'not signed in'; end if;
  pr := public.ds_row(uid);
  if pr.under_spot is null or pr.under_live or pr.under_wins < 1 then return 0; end if;
  bank := (public.ds_spot(pr.under_spot)).stake * (1 << pr.under_wins);
  update public.ds_progress set coins = coins + bank, under_spot = null, under_wins = 0, updated_at = now() where user_id = uid;
  return bank;
end $$;

-- Кошелёк вошедшего игрока (создаёт строку при первом входе в Drive Slam). Клиент читает его вместо select из таблицы.
create or replace function public.ds_me() returns public.ds_progress
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  return public.ds_row(auth.uid());
end $$;

revoke execute on function public.ds_me from public, anon;
grant execute on function public.ds_me to authenticated;
revoke execute on function public.ds_record_match, public.ds_buy_item, public.ds_equip, public.ds_claim_guest,
  public.ds_under_enter, public.ds_under_next, public.ds_under_result, public.ds_under_take from public, anon;
grant execute on function public.ds_record_match, public.ds_buy_item, public.ds_equip, public.ds_claim_guest,
  public.ds_under_enter, public.ds_under_next, public.ds_under_result, public.ds_under_take to authenticated;
revoke execute on function public.ds_row, public.ds_earned from public, anon, authenticated;


-- ——— Сетевая игра: рейтинг и ставки ———
-- Меняет их только сервер игры (Cloudflare): каждый вызов подписан HMAC-SHA256 ключом из private.online_secret.
-- Ключ вписывается отдельной командой в SQL Editor (его нет в этом файле): insert into private.online_secret values ('…');
-- Ставка: online_stake списывает монеты в залог в начале матча (stake = 0 — матч без ставки, но с рейтингом).
-- Итог: online_settle выплачивает payout (победа — 2×ставка, поражение — 0, отмена — ставка обратно) и пишет рейтинг.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
create table if not exists private.online_secret (k text not null);
revoke all on schema private from anon, authenticated;

alter table public.progress add column if not exists rating integer not null default 1000;
alter table public.progress add column if not exists online_played integer not null default 0;
alter table public.progress add column if not exists online_wins integer not null default 0;

create table if not exists public.online_escrow (
  match_id   text not null,
  user_id    uuid not null references auth.users on delete cascade,
  stake      integer not null check (stake >= 0),
  settled    boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (match_id, user_id)
);
alter table public.online_escrow enable row level security; -- политик нет: через API таблицу не видно

create or replace function private.online_check(p_payload text, p_ts bigint, p_sig text) returns void
language plpgsql security definer set search_path = '' as $$
declare s text;
begin
  select k into s from private.online_secret limit 1;
  if s is null or encode(extensions.hmac(p_payload, s, 'sha256'), 'hex') <> p_sig then raise exception 'bad signature'; end if;
  if abs(extract(epoch from now()) * 1000 - p_ts) > 300000 then raise exception 'stale'; end if; -- подпись живёт 5 минут
end $$;

-- Возвращает монеты после залога или −1, если монет не хватает.
create or replace function public.online_stake(p_match text, p_user uuid, p_stake int, p_ts bigint, p_sig text) returns integer
language plpgsql security definer set search_path = '' as $$
declare c int;
begin
  perform private.online_check(concat_ws('|', 'stake', p_match, p_user, p_stake, p_ts), p_ts, p_sig);
  if p_stake < 0 or p_stake > 1000 then raise exception 'bad stake'; end if;
  perform public.ds_row(p_user); -- сетевая игра — это Drive Slam: кошелёк ds_progress
  update public.ds_progress set coins = coins - p_stake, updated_at = now() where user_id = p_user and coins >= p_stake returning coins into c;
  if c is null then return -1; end if;
  insert into public.online_escrow (match_id, user_id, stake) values (p_match, p_user, p_stake);
  return c;
end $$;

-- p_counted = false — матч отменён (вернуть залог, рейтинг и счётчики не трогать).
drop function if exists public.online_settle(text, uuid, int, int, boolean, bigint, text);
create or replace function public.online_settle(p_match text, p_user uuid, p_payout int, p_rating int, p_won boolean, p_counted boolean, p_ts bigint, p_sig text) returns integer
language plpgsql security definer set search_path = '' as $$
declare st int; c int;
begin
  perform private.online_check(concat_ws('|', 'settle', p_match, p_user, p_payout, p_rating, p_won, p_counted, p_ts), p_ts, p_sig);
  update public.online_escrow set settled = true where match_id = p_match and user_id = p_user and not settled returning stake into st;
  if st is null then raise exception 'no escrow'; end if;
  if p_payout < 0 or p_payout > 2 * st then raise exception 'bad payout'; end if;
  if p_counted then
    perform public.ds_row(p_user);
    update public.ds_progress set coins = coins + p_payout, rating = greatest(100, least(3000, p_rating)),
      online_played = online_played + 1, online_wins = online_wins + (case when p_won then 1 else 0 end), updated_at = now()
      where user_id = p_user returning coins into c;
    -- Скины за лиги рейтинга (границы — решение координатора, легко поменять): национальная 1100, континентальная 1250, мировая 1400.
    update public.ds_progress set owned = owned || array(
        select x from unnest(array['pennant', 'predator', 'comet']) with ordinality as t(x, i)
        where p_rating >= (array[1100, 1250, 1400])[i] and not (x = any(owned)))
      where user_id = p_user;
  else
    perform public.ds_row(p_user);
    update public.ds_progress set coins = coins + st, updated_at = now() where user_id = p_user returning coins into c;
  end if;
  return c;
end $$;

revoke all on function private.online_check from public, anon, authenticated;
grant execute on function public.online_stake, public.online_settle to anon, authenticated;
