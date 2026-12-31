-- A hidden session tells its athlete the sport and time of day, and nothing else. Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'coach.a@example.test'),
  ('00000000-0000-4000-a000-00000000000b', 'coach.b@example.test'),
  ('00000000-0000-4000-a000-0000000000a1', 'a1@example.test');
update profiles set role = 'coach' where id in ('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-00000000000b');
insert into coach_athletes (coach_id, athlete_id) values
  ('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-0000000000a1');

-- The coach writes one hidden session and one shown.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-00000000000a", "role": "authenticated"}', true);
select lives_ok($$insert into planned_workouts (athlete_id, id, day, body) values
  ('00000000-0000-4000-a000-0000000000a1', 'secret', (now() at time zone 'Asia/Kuala_Lumpur')::date,
    '{"id": "secret", "day": 5, "order": 0, "sport": "run", "startMinute": 1020, "hidden": true, "title": "15 x 1min", "coachNote": "all out", "plannedDurationS": 4200, "steps": [1]}'),
  ('00000000-0000-4000-a000-0000000000a1', 'open', (now() at time zone 'Asia/Kuala_Lumpur')::date + 1, '{"id": "open", "sport": "bike", "title": "Easy ride"}')$$,
  'the coach writes a hidden session');
select is((select body ->> 'title' from planned_workouts_seen where id = 'secret'), '15 x 1min', 'the coach reads all of it');
select lives_ok($$insert into planned_workouts (athlete_id, id, day, body) values
  ('00000000-0000-4000-a000-0000000000a1', 'secret', (now() at time zone 'Asia/Kuala_Lumpur')::date,
    '{"id": "secret", "day": 5, "order": 0, "sport": "run", "startMinute": 1020, "hidden": true, "title": "16 x 1min", "plannedDurationS": 4200}')
  on conflict (athlete_id, id) do update set body = excluded.body$$, 'and can save over it, as the app does');

-- The athlete.
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000000a1", "role": "authenticated"}', true);
select is((select array_agg(id) from planned_workouts), array['open'], 'the athlete cannot read a hidden session in the table');
select is((select body from planned_workouts_seen where id = 'secret'),
  '{"withheld": true, "id": "secret", "day": 5, "order": 0, "sport": "run", "startMinute": 1020}'::jsonb,
  'the view gives them its sport and time of day only');
select is((select body ->> 'title' from planned_workouts_seen where id = 'open'), 'Easy ride', 'a shown session is whole');
select throws_ok($$update planned_workouts_seen set day = current_date$$, '42501', null, 'nobody writes through the view');
select throws_ok($$delete from planned_workouts_seen$$, '42501', null, 'or deletes through it');
select is_empty($$update planned_workouts set body = body - 'hidden' where id = 'secret' returning id$$, 'the athlete cannot unhide it');

-- Someone else's coach, and a visitor.
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-00000000000b", "role": "authenticated"}', true);
select is((select count(*)::int from planned_workouts_seen), 0, 'another coach sees nothing');
set local role anon;
select throws_ok($$select * from planned_workouts_seen$$, '42501', null, 'a signed-out visitor cannot read the view');

-- The reminder must not give it away.
reset role;
select set_config('request.jwt.claims', '', true);
insert into consents (user_id, purpose, granted, text_version) values ('00000000-0000-4000-a000-0000000000a1', 'health_data', true, '2026-11');
insert into private.push_keys (url, vapid, job_key) select 'http://x', '{}', gen_random_uuid() where not exists (select 1 from private.push_keys);
insert into reminders (user_id, push, email, send_at, time_zone) values
  ('00000000-0000-4000-a000-0000000000a1', false, true, '18:00', 'Asia/Kuala_Lumpur');
create temp table at_six as select ((now() at time zone 'Asia/Kuala_Lumpur')::date + time '18:30') at time zone 'Asia/Kuala_Lumpur' as t;
select is((select count(*)::int from claim_reminders((select job_key from private.push_keys limit 1), true, (select t from at_six))), 0,
  'no reminder about a hidden session');

-- The coach shows it.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-00000000000a", "role": "authenticated"}', true);
select lives_ok($$update planned_workouts set body = body - 'hidden' where id = 'secret'$$, 'the coach shows it');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000000a1", "role": "authenticated"}', true);
select is((select body ->> 'title' from planned_workouts_seen where id = 'secret'), '16 x 1min', 'then the athlete reads all of it');
select is((select count(*)::int from planned_workouts), 2, 'in the table too');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select sessions #>> '{0,sport}' from claim_reminders((select job_key from private.push_keys limit 1), true, (select t from at_six))), 'run',
  'and the reminder covers it');

-- Without a coach there is nobody to hide it: the athlete plans for themself.
update planned_workouts set body = body || '{"hidden": true}' where id = 'secret';
update coach_athletes set status = 'ended', ended_at = now() where athlete_id = '00000000-0000-4000-a000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000000a1", "role": "authenticated"}', true);
select is((select body ->> 'title' from planned_workouts_seen where id = 'secret'), '16 x 1min', 'after the coaching ends the plan is theirs');
reset role;
select ok(not has_table_privilege('authenticated', 'planned_workouts_seen', 'INSERT'), 'no insert right on the view');

select * from finish();
rollback;
