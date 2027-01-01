-- A coach's nickname, photo and group for an athlete go with the link (20261229000000_forget_athlete.sql).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(5);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'coach@example.test'),
  ('00000000-0000-4000-a000-0000000000a1', 'a1@example.test'),
  ('00000000-0000-4000-a000-0000000000a2', 'a2@example.test'),
  ('00000000-0000-4000-a000-0000000000a3', 'a3@example.test');
update profiles set role = 'coach' where id = '00000000-0000-4000-a000-00000000000a';
insert into coach_athletes (coach_id, athlete_id)
  select '00000000-0000-4000-a000-00000000000a', id from profiles where id <> '00000000-0000-4000-a000-00000000000a' and id::text like '00000000-0000-4000-a000-0000000000a%';
insert into settings (owner_id, id, body)
  select '00000000-0000-4000-a000-00000000000a', 'coach', jsonb_build_object('theme', 'dark',
    'nicknames', jsonb_object_agg(id, 'N'), 'photos', jsonb_object_agg(id, 'P'), 'groups', jsonb_object_agg(id, 'G'))
  from profiles where id in ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-0000000000a2', '00000000-0000-4000-a000-0000000000a3');
create function pg_temp.kept() returns text language sql as $$
  select (select string_agg(right(k, 2), ',' order by k) from jsonb_object_keys(body -> 'nicknames') k) || ' '
    || (select string_agg(right(k, 2), ',' order by k) from jsonb_object_keys(body -> 'photos') k) || ' '
    || (select string_agg(right(k, 2), ',' order by k) from jsonb_object_keys(body -> 'groups') k) || ' ' || (body ->> 'theme')
  from public.settings where id = 'coach' and owner_id = '00000000-0000-4000-a000-00000000000a'
$$;

-- The athlete ends the link themself: they cannot read or write the coach's settings, the trigger can.
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000000a1", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok($$update coach_athletes set status = 'ended' where athlete_id = '00000000-0000-4000-a000-0000000000a1'$$, 'an athlete leaves');
reset role;
select is(pg_temp.kept(), 'a2,a3 a2,a3 a2,a3 dark', 'their nickname, photo and group go, the rest stays');
-- A device of the coach's that was offline sends its old copy.
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-00000000000a", "role": "authenticated"}', true);
set local role authenticated;
insert into settings (owner_id, id, body) values ('00000000-0000-4000-a000-00000000000a', 'coach', '{"theme": "dark",
  "nicknames": {"00000000-0000-4000-a000-0000000000a1": "N", "00000000-0000-4000-a000-0000000000a2": "N", "00000000-0000-4000-a000-0000000000a3": "N"},
  "photos": {"00000000-0000-4000-a000-0000000000a1": "P", "00000000-0000-4000-a000-0000000000a2": "P", "00000000-0000-4000-a000-0000000000a3": "P"},
  "groups": {"00000000-0000-4000-a000-0000000000a1": "G", "00000000-0000-4000-a000-0000000000a2": "G", "00000000-0000-4000-a000-0000000000a3": "G"}}')
  on conflict (owner_id, id) do update set body = excluded.body;
reset role;
select is(pg_temp.kept(), 'a2,a3 a2,a3 a2,a3 dark', 'and an old copy does not bring them back');
delete from auth.users where id = '00000000-0000-4000-a000-0000000000a2';
select is(pg_temp.kept(), 'a3 a3 a3 dark', 'and when an athlete deletes their account');
select lives_ok($$delete from auth.users where id = '00000000-0000-4000-a000-00000000000a'$$, 'a coach can still delete theirs');
select * from finish();
rollback;
