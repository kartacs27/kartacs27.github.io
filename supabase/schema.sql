-- =====================================================================
-- Fűtés-felmérés – adatbázisséma és jogosultságok (Supabase / Postgres)
--
-- Futtatás: Supabase Dashboard → SQL Editor → New query → ezt a teljes
-- fájlt bemásolni → Run. Többször is lefuttatható (idempotens).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Segédfüggvények
-- ---------------------------------------------------------------------

-- Lakásszám normalizálása: szóközök összevonása, nagybetű ("3/12", "A/4").
create or replace function public.normalize_apartment_no(p_no text)
returns text language sql immutable as $$
  select upper(regexp_replace(trim(coalesce(p_no, '')), '\s+', ' ', 'g'))
$$;

-- A lakásszámból képzett technikai e-mail-cím (a Supabase Auth ezt használja
-- felhasználónévként). FONTOS: egyeznie kell az assets/app.js aptEmail()
-- függvényével és a config.js emailDomain értékével.
create or replace function public.apartment_email(p_no text)
returns text language sql immutable as $$
  select 'lakas-'
      || trim(both '-' from regexp_replace(lower(public.normalize_apartment_no(p_no)), '[^a-z0-9]+', '-', 'g'))
      || '@lakok.futes-felmeres.hu'
$$;

-- ---------------------------------------------------------------------
-- Táblák
-- ---------------------------------------------------------------------

create table if not exists public.apartments (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null unique references auth.users(id) on delete cascade,
  apartment_no  text not null unique,
  first_name    text not null check (char_length(first_name) between 1 and 40),
  orientation   text not null check (orientation in ('S', 'E', 'W', 'N')),
  floor         smallint check (floor between 0 and 30),  -- a lakásszámból: 504 → 5
  measured_at   timestamptz not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.rooms (
  id            uuid primary key default gen_random_uuid(),
  apartment_id  uuid not null references public.apartments(id) on delete cascade,
  position      smallint not null check (position between 1 and 4),  -- 1 = nappali, 2..4 = 1..3. szoba
  label         text check (char_length(label) <= 40),
  set_temp      numeric(4,1) not null check (set_temp between 10 and 30),
  actual_temp   numeric(4,1) not null check (actual_temp between 5 and 35),
  delta         numeric(4,1) generated always as (actual_temp - set_temp) stored,
  unique (apartment_id, position)
);

create index if not exists rooms_apartment_id_idx on public.rooms(apartment_id);

-- Hőérzet szobánként: -1 = hidegebb, 0 = pont jó, 1 = melegebb
alter table public.rooms add column if not exists feeling smallint check (feeling in (-1, 0, 1));

-- Helyreállító kódok: kliensről nem elérhető séma, csak hash-t tárolunk.
create table if not exists private.recovery_codes (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  code_hash        text not null,
  failed_attempts  int not null default 0,
  locked_until     timestamptz,
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Jogosultságok (RLS)
--   olvasás: mindenki (belépés nélkül is) – a dashboard nyilvános
--   írás:    csak a save_my_apartment() függvényen át, a saját lakásra
-- ---------------------------------------------------------------------

alter table public.apartments enable row level security;
alter table public.rooms      enable row level security;

-- Az adatokat csak a regisztrált (belépett) lakók látják.
drop policy if exists "apartments readable by everyone" on public.apartments;
drop policy if exists "apartments readable by residents" on public.apartments;
create policy "apartments readable by residents" on public.apartments
  for select to authenticated using (true);

drop policy if exists "rooms readable by everyone" on public.rooms;
drop policy if exists "rooms readable by residents" on public.rooms;
create policy "rooms readable by residents" on public.rooms
  for select to authenticated using (true);

revoke all on public.apartments, public.rooms from anon, authenticated;
-- Az owner_id oszlop nem olvasható kliensről.
grant select (id, apartment_no, first_name, orientation, floor, measured_at, created_at, updated_at)
  on public.apartments to authenticated;
grant select (id, apartment_id, position, label, set_temp, actual_temp, delta, feeling)
  on public.rooms to authenticated;

-- ---------------------------------------------------------------------
-- Helyreállító kód generálása (belső)
-- ---------------------------------------------------------------------

create or replace function private.new_recovery_code(p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- nincs 0/O, 1/I/L
  bytes bytea := extensions.gen_random_bytes(8);
  code  text := '';
  i     int;
begin
  for i in 0..7 loop
    code := code || substr(alphabet, 1 + (get_byte(bytes, i) % length(alphabet)), 1);
  end loop;
  code := substr(code, 1, 4) || '-' || substr(code, 5, 4);

  insert into private.recovery_codes (user_id, code_hash)
  values (p_user, extensions.crypt(code, extensions.gen_salt('bf')))
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, failed_attempts = 0, locked_until = null, created_at = now();

  return code;
end $$;

revoke all on function private.new_recovery_code(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- RPC: új helyreállító kód a bejelentkezett lakónak
-- ---------------------------------------------------------------------

create or replace function public.issue_recovery_code()
returns text language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Nincs bejelentkezve.';
  end if;
  return private.new_recovery_code(auth.uid());
end $$;

revoke all on function public.issue_recovery_code() from public, anon;
grant execute on function public.issue_recovery_code() to authenticated;

-- ---------------------------------------------------------------------
-- RPC: elfelejtett jelszó – lakásszám + helyreállító kód → új jelszó
-- Hibát nem kivétellel jelez (különben a hibás próbálkozások számlálója
-- is visszagörgetődne), hanem {ok:false, error:"..."} választ ad.
-- ---------------------------------------------------------------------

create or replace function public.reset_password_with_code(
  p_apartment_no text, p_code text, p_new_password text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  generic constant text := 'Hibás lakásszám vagy helyreállító kód.';
  v_user  uuid;
  v_rec   private.recovery_codes%rowtype;
  v_code  text;
begin
  if p_new_password is null or char_length(p_new_password) < 6 then
    return jsonb_build_object('ok', false, 'error', 'A jelszó legalább 6 karakter legyen.');
  end if;

  select id into v_user from auth.users where email = public.apartment_email(p_apartment_no);
  if v_user is null then
    return jsonb_build_object('ok', false, 'error', generic);
  end if;

  select * into v_rec from private.recovery_codes where user_id = v_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', generic);
  end if;

  if v_rec.locked_until is not null and v_rec.locked_until > now() then
    return jsonb_build_object('ok', false, 'error',
      'Túl sok hibás próbálkozás. Próbáld újra 15 perc múlva.');
  end if;

  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_code := substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4);

  if extensions.crypt(v_code, v_rec.code_hash) <> v_rec.code_hash then
    update private.recovery_codes
       set failed_attempts = case when failed_attempts + 1 >= 5 then 0 else failed_attempts + 1 end,
           locked_until    = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' else null end
     where user_id = v_user;
    return jsonb_build_object('ok', false, 'error', generic);
  end if;

  update auth.users
     set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf', 10)),
         updated_at = now()
   where id = v_user;

  -- minden korábbi bejelentkezés érvénytelenítése
  delete from auth.sessions where user_id = v_user;

  return jsonb_build_object('ok', true, 'recovery_code', private.new_recovery_code(v_user));
end $$;

revoke all on function public.reset_password_with_code(text, text, text) from public;
grant execute on function public.reset_password_with_code(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- RPC: saját lakás adatainak mentése (létrehozás vagy felülírás)
-- p = { first_name, orientation, measured_at,   (az emelet a lakásszámból jön)
--       rooms: [{ set_temp, actual_temp, feeling }, ...] }   (1. = nappali, utána 1..3. szoba)
-- ---------------------------------------------------------------------

create or replace function public.save_my_apartment(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
  v_no    text;
  v_id    uuid;
  r       jsonb;
  i       int := 0;
begin
  if v_uid is null then
    raise exception 'Nincs bejelentkezve.';
  end if;

  select email, public.normalize_apartment_no(raw_user_meta_data ->> 'apartment_no')
    into v_email, v_no
    from auth.users where id = v_uid;

  -- a lakásszámnak egyeznie kell azzal, amivel regisztrált
  if v_no = '' or public.apartment_email(v_no) <> v_email then
    raise exception 'A lakásszám nem egyezik a regisztrációval.';
  end if;

  -- lakásszám = emelet + kétjegyű ajtószám (pl. 504 = 5. emelet, 04-es ajtó)
  if v_no !~ '^[0-9]{1,4}$' then
    raise exception 'A lakásszám csak számjegyekből állhat (pl. 504).';
  end if;

  if coalesce(trim(p ->> 'first_name'), '') = '' or coalesce(p ->> 'orientation', '') = ''
     or coalesce(p ->> 'measured_at', '') = '' then
    raise exception 'A keresztnév, a fekvés és a mérés időpontja kötelező.';
  end if;

  if jsonb_typeof(p -> 'rooms') is distinct from 'array'
     or jsonb_array_length(p -> 'rooms') not between 1 and 4 then
    raise exception 'A szobák száma 1 és 4 között legyen.';
  end if;

  insert into public.apartments (owner_id, apartment_no, first_name, orientation, floor, measured_at)
  values (v_uid, v_no, trim(p ->> 'first_name'), p ->> 'orientation',
          (v_no::int / 100)::smallint, (p ->> 'measured_at')::timestamptz)
  on conflict (owner_id) do update
    set first_name  = excluded.first_name,
        orientation = excluded.orientation,
        floor       = excluded.floor,
        measured_at = excluded.measured_at,
        updated_at  = now()
  returning id into v_id;

  delete from public.rooms where apartment_id = v_id;

  for r in select value from jsonb_array_elements(p -> 'rooms') loop
    i := i + 1;
    if nullif(r ->> 'set_temp', '') is null or nullif(r ->> 'actual_temp', '') is null
       or nullif(r ->> 'feeling', '') is null then
      raise exception 'Minden szobánál kötelező a beállított és a mért hőmérséklet, valamint a hőérzet.';
    end if;
    insert into public.rooms (apartment_id, position, label, set_temp, actual_temp, feeling)
    values (v_id, i, case when i = 1 then 'Nappali' else (i - 1) || '. szoba' end,
            (r ->> 'set_temp')::numeric, (r ->> 'actual_temp')::numeric,
            nullif(r ->> 'feeling', '')::smallint);
  end loop;

  return v_id;
end $$;

revoke all on function public.save_my_apartment(jsonb) from public, anon;
grant execute on function public.save_my_apartment(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Saját adatok törlése (GDPR): a felhasználó törli a saját fiókját;
-- a lakás, a szobák és a helyreállító kód kaszkádolva törlődik.
-- ---------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Nincs bejelentkezve.';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- =====================================================================
-- Tippek, trükkök: lakók tippjei, válaszok és csillagok
-- Olvasni bárki tud; írni, válaszolni és csillagozni csak belépve.
-- A hozzászólások névtelenek: a szerző azonosítója nem olvasható, csak a szerző
-- tudja meg (my_tip_ids), mely hozzászólások az övéi.
-- =====================================================================
create table if not exists public.tips (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references auth.users(id) on delete cascade,
  parent_id   uuid references public.tips(id) on delete cascade,
  body        text not null check (char_length(body) between 3 and 2000),
  stars       integer not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists tips_parent_idx on public.tips(parent_id);
alter table public.tips drop column if exists author_name;

create table if not exists public.tip_stars (
  tip_id     uuid not null references public.tips(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tip_id, user_id)
);

alter table public.tips enable row level security;
alter table public.tip_stars enable row level security;

drop policy if exists tips_read on public.tips;
create policy tips_read on public.tips for select to authenticated using (true);
-- a csillagokból mindenki csak a sajátját látja (hogy tudja, mit csillagozott)
drop policy if exists tip_stars_own on public.tip_stars;
create policy tip_stars_own on public.tip_stars for select using (user_id = auth.uid());

revoke all on public.tips, public.tip_stars from anon, authenticated;
grant select (id, parent_id, body, stars, created_at) on public.tips to authenticated;
grant select (tip_id) on public.tip_stars to authenticated;

-- új tipp vagy válasz
create or replace function public.add_tip(p_body text, p_parent uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_body text := trim(coalesce(p_body, ''));
  v_id   uuid;
begin
  if v_uid is null then raise exception 'A hozzászóláshoz lépj be.'; end if;
  if char_length(v_body) < 3 then raise exception 'Írj legalább pár szót.'; end if;
  if char_length(v_body) > 2000 then raise exception 'Legfeljebb 2000 karakter lehet.'; end if;
  if p_parent is not null and not exists (select 1 from public.tips where id = p_parent and parent_id is null) then
    raise exception 'Ez a tipp már nem létezik.';
  end if;
  if (select count(*) from public.tips where author_id = v_uid and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Mára elérted a hozzászólások számának korlátját.';
  end if;
  insert into public.tips (author_id, parent_id, body)
  values (v_uid, p_parent, v_body) returning id into v_id;
  return v_id;
end $$;

-- saját tipp / válasz törlése (a válaszaival együtt)
create or replace function public.delete_tip(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Nincs bejelentkezve.'; end if;
  delete from public.tips where id = p_id and author_id = auth.uid();
  if not found then raise exception 'Csak a saját hozzászólásodat törölheted.'; end if;
end $$;

-- csillag be/ki; visszaadja az új csillagszámot
create or replace function public.toggle_tip_star(p_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_n   integer;
begin
  if v_uid is null then raise exception 'A csillagozáshoz lépj be.'; end if;
  if exists (select 1 from public.tips where id = p_id and author_id = v_uid) then
    raise exception 'A saját hozzászólásodat nem csillagozhatod.';
  end if;
  if not exists (select 1 from public.tips where id = p_id) then raise exception 'Ez a tipp már nem létezik.'; end if;
  if exists (select 1 from public.tip_stars where tip_id = p_id and user_id = v_uid) then
    delete from public.tip_stars where tip_id = p_id and user_id = v_uid;
  else
    insert into public.tip_stars (tip_id, user_id) values (p_id, v_uid);
  end if;
  update public.tips set stars = (select count(*) from public.tip_stars where tip_id = p_id)
   where id = p_id returning stars into v_n;
  return v_n;
end $$;

-- a bejelentkezett lakó saját hozzászólásai (hogy törölhesse őket)
create or replace function public.my_tip_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select id from public.tips where author_id = auth.uid();
$$;
revoke all on function public.my_tip_ids() from public, anon;
grant execute on function public.my_tip_ids() to authenticated;

revoke all on function public.add_tip(text, uuid), public.delete_tip(uuid), public.toggle_tip_star(uuid) from public, anon;
grant execute on function public.add_tip(text, uuid), public.delete_tip(uuid), public.toggle_tip_star(uuid) to authenticated;

-- fiók törlésekor a leadott csillagok is törlődnek: a számlálók frissítése
create or replace function private.recount_stars_after_user_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.tips set stars = stars - 1 where id = old.tip_id and stars > 0;
  return old;
end $$;
drop trigger if exists tip_stars_recount on public.tip_stars;
create trigger tip_stars_recount after delete on public.tip_stars
  for each row execute function private.recount_stars_after_user_delete();
