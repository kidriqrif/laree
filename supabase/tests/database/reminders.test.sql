-- Who gets a training reminder, and when (20261228000000_reminders.sql).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(24);

-- The stack may hold rows of its own.
delete from reminders;
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000000a1', 'a1@example.test'),
  ('00000000-0000-4000-a000-0000000000b1', 'b1@example.test');
-- 07:30 in Kuala Lumpur on 1 December 2026; 23:30 the day before in London.
create function pg_temp.at(t text default '2026-12-01 07:30+08') returns timestamptz language sql as $$ select t::timestamptz $$;
create function pg_temp.claimed(t timestamptz default pg_temp.at(), mail boolean default true) returns integer
language sql as $$ select count(*)::int from public.claim_reminders(mail, t) $$;
create function pg_temp.again() returns void language sql as $$ update public.reminders set sent_on = null, emailed_at = null $$;
create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
insert into planned_workouts (athlete_id, id, day, body) values
  ('00000000-0000-4000-a000-0000000000a1', 'w2', '2026-12-01', '{"sport": "swim", "plannedDurationS": 1800, "order": 1, "title": "Secret"}'),
  ('00000000-0000-4000-a000-0000000000a1', 'w1', '2026-12-01', '{"sport": "run", "plannedDurationS": 2400, "order": 0}');

-- ---- A person sets only their own choice. ----
select pg_temp.login('00000000-0000-4000-a000-0000000000a1');
set local role authenticated;
select lives_ok($$insert into reminders (user_id, email) values ('00000000-0000-4000-a000-0000000000a1', true)$$, 'a person turns on email');
select throws_ok($$insert into reminders (user_id, email) values ('00000000-0000-4000-a000-0000000000b1', true)$$, '42501', null, 'not for someone else');
select throws_ok($$select stop_key from reminders$$, '42501', null, 'the unsubscribe key is not readable');
select throws_ok($$update reminders set sent_on = null$$, '42501', null, 'nor can a person ask for a second reminder');
select throws_ok($$update reminders set send_at = '23:00'$$, '23514', null, 'no reminders at night');
select throws_ok($$select * from claim_reminders(true)$$, '42501', null, 'only the server claims');
select throws_ok($$select push_keys()$$, '42501', null, 'only the server reads the signing key');
select throws_ok(format('select save_push_subscription(%L, %L, %L)', 'https://evil.example/fcm.googleapis.com/', repeat('a', 87), repeat('b', 22)),
  '23514', null, 'the server sends only to a browser push service');
select lives_ok(format('select save_push_subscription(%L, %L, %L)', 'https://fcm.googleapis.com/send/1', repeat('a', 87), repeat('b', 22)), 'a browser is saved');
select pg_temp.login('00000000-0000-4000-a000-0000000000b1');
select is((select count(*)::int from reminders) + (select count(*)::int from push_subscriptions), 0, 'another person sees neither');
select save_push_subscription('https://fcm.googleapis.com/send/1', repeat('a', 87), repeat('b', 22));
select is((select count(*)::int from push_subscriptions), 1, 'a shared browser moves to whoever signed in last');
reset role;
delete from push_subscriptions;

-- ---- Who is due. ----
select is(pg_temp.claimed(pg_temp.at('2026-12-01 06:59+08')), 0, 'not before the chosen time');
select is(pg_temp.claimed(pg_temp.at('2026-12-01 09:00+08')), 0, 'not two hours late');
select is(pg_temp.claimed(pg_temp.at('2026-12-02 07:30+08')), 0, 'not on a rest day');
select is((select to_jsonb(c) - 'stop_key' from claim_reminders(true, pg_temp.at()) c),
  '{"user_id": "00000000-0000-4000-a000-0000000000a1", "push": false, "email": "a1@example.test", "check_in": true,
    "sessions": [{"sport": "run", "seconds": 2400}, {"sport": "swim", "seconds": 1800}]}'::jsonb,
  'due: the sessions in order, without their titles');
select is(pg_temp.claimed(), 0, 'once a day');
select pg_temp.again();
insert into activities (athlete_id, id, day, body) values ('00000000-0000-4000-a000-0000000000a1', 'x1', '2026-12-01', '{"matchedWorkoutId": "w1"}');
select is((select jsonb_array_length(sessions) from claim_reminders(true, pg_temp.at())), 1, 'a logged session is left out');
select pg_temp.again();
insert into check_ins (athlete_id, id, day, body) values
  ('00000000-0000-4000-a000-0000000000a1', 'c1', '2026-12-01', '{"unwell": {"kind": "ill", "note": ""}}');
select is(pg_temp.claimed(), 0, 'none on a day the person is ill');
update check_ins set body = '{"mood": 4}' where id = 'c1';
select is((select check_in from claim_reminders(true, pg_temp.at())), false, 'no nudge for a check-in already made');
select pg_temp.again();
update reminders set time_zone = 'Europe/London';
select is(pg_temp.claimed(), 0, 'the time is the person''s own');
update reminders set time_zone = 'Not/AZone';
select is(pg_temp.claimed(), 1, 'an unknown zone does not stop reminders');
select pg_temp.again();
select is(pg_temp.claimed(mail => false), 0, 'no email when none can be sent');
update reminders set push = true;
select is(pg_temp.claimed(mail => false), 0, 'nor a push without a browser to send it to');
insert into push_subscriptions values ('https://fcm.googleapis.com/send/2', '00000000-0000-4000-a000-0000000000a1', repeat('a', 87), repeat('b', 22));
-- 300 other people were emailed in the last 24 hours.
insert into auth.users (id, email) select gen_random_uuid(), 'n' || n || '@example.test' from generate_series(1, 300) n;
insert into reminders (user_id, emailed_at) select id, pg_temp.at() from auth.users where email like 'n%@example.test';
select is((select push and email is null from claim_reminders(true, pg_temp.at())), true, 'past the email limit, the push still goes');

select * from finish();
rollback;
