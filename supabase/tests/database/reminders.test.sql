-- Who gets a training reminder, and when (20261228000000_reminders.sql).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(34);

-- The stack may hold rows of its own.
delete from reminders;
delete from private.push_keys;
insert into private.push_keys (url, vapid, job_key) values ('http://x', '{}', '00000000-0000-4000-a000-00000000000f');
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000000a1', 'a1@example.test'),
  ('00000000-0000-4000-a000-0000000000b1', 'b1@example.test');
-- 07:30 in Kuala Lumpur on 1 December 2026; 23:30 the day before in London.
create function pg_temp.at(t text default '2026-12-01 07:30+08') returns timestamptz language sql as $$ select t::timestamptz $$;
create function pg_temp.claimed(t timestamptz default pg_temp.at(), mail boolean default true) returns integer
language sql as $$ select count(*)::int from public.claim_reminders('00000000-0000-4000-a000-00000000000f', mail, t) $$;
create function pg_temp.again() returns void language sql as $$ update public.reminders set sent_on = null $$;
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
select throws_ok($$select * from claim_reminders('00000000-0000-4000-a000-00000000000f', true)$$, '42501', null, 'only the server claims');
select throws_ok($$select push_keys()$$, '42501', null, 'only the server reads the signing key');
select throws_ok(format('select save_push_subscription(auth.uid(), %L, %L, %L)', 'https://evil.example/fcm.googleapis.com/', repeat('a', 87), repeat('b', 22)),
  '23514', null, 'the server sends only to a browser push service');
select throws_ok(format('select save_push_subscription(auth.uid(), %L, %L, %L)', 'https://evil.example/a.notify.windows.com/', repeat('a', 87), repeat('b', 22)),
  '23514', null, 'whichever push service the rest of the address names');
select throws_ok(format('select save_push_subscription(auth.uid(), %L, %L, %L)', 'https://www.google.com/search', repeat('a', 87), repeat('b', 22)),
  '23514', null, 'nor to any other address at Google');
select throws_ok(format('select save_push_subscription(%L, %L, %L, %L)', '00000000-0000-4000-a000-0000000000b1', 'https://fcm.googleapis.com/fcm/send/1', repeat('a', 87), repeat('b', 22)),
  '42501', null, 'a request made for someone else saves nothing');
select lives_ok(format('select save_push_subscription(auth.uid(), %L, %L, %L)', 'https://fcm.googleapis.com/fcm/send/1', repeat('a', 87), repeat('b', 22)), 'a browser is saved');
select pg_temp.login('00000000-0000-4000-a000-0000000000b1');
select is((select count(*)::int from reminders) + (select count(*)::int from push_subscriptions), 0, 'another person sees neither');
select save_push_subscription(auth.uid(), 'https://fcm.googleapis.com/fcm/send/1', repeat('a', 87), repeat('b', 22));
select is((select count(*)::int from push_subscriptions), 1, 'a shared browser moves to whoever signed in last');
select pg_temp.login('00000000-0000-4000-a000-0000000000a1');
delete from push_subscriptions;
select pg_temp.login('00000000-0000-4000-a000-0000000000b1');
select is((select count(*)::int from push_subscriptions), 1, 'nobody removes another person''s browser');
delete from push_subscriptions;
select is((select count(*)::int from push_subscriptions), 0, 'a person removes their own');
reset role;
select throws_ok($$select * from claim_reminders(gen_random_uuid(), true)$$, '42501', null, 'a run needs the job''s key');

-- ---- Who is due. ----
select is(pg_temp.claimed(pg_temp.at('2026-12-01 06:59+08')), 0, 'not before the chosen time');
select is(pg_temp.claimed(pg_temp.at('2026-12-01 09:00+08')), 0, 'not two hours late');
select is(pg_temp.claimed(pg_temp.at('2026-12-02 07:30+08')), 0, 'not on a rest day');
select is((select to_jsonb(c) - 'stop_key' from claim_reminders('00000000-0000-4000-a000-00000000000f', true, pg_temp.at()) c),
  '{"user_id": "00000000-0000-4000-a000-0000000000a1", "push": false, "email": "a1@example.test", "check_in": true,
    "sessions": [{"sport": "run", "seconds": 2400}, {"sport": "swim", "seconds": 1800}]}'::jsonb,
  'due: the sessions in order, without their titles');
select is(pg_temp.claimed(), 0, 'once a day');
select pg_temp.again();
insert into activities (athlete_id, id, day, body) values ('00000000-0000-4000-a000-0000000000a1', 'x1', '2026-12-01', '{"matchedWorkoutId": "w1"}');
select is((select jsonb_array_length(sessions) from claim_reminders('00000000-0000-4000-a000-00000000000f', true, pg_temp.at())), 1, 'a logged session is left out');
select pg_temp.again();
insert into check_ins (athlete_id, id, day, body) values
  ('00000000-0000-4000-a000-0000000000a1', 'c1', '2026-12-01', '{"unwell": {"kind": "ill", "note": ""}}');
select is(pg_temp.claimed(), 0, 'none on a day the person is ill');
update check_ins set body = '{"mood": 4}' where id = 'c1';
select is((select check_in from claim_reminders('00000000-0000-4000-a000-00000000000f', true, pg_temp.at())), false, 'no nudge for a check-in already made');
select pg_temp.again();
update reminders set time_zone = 'Europe/London';
select is(pg_temp.claimed(), 0, 'the time is the person''s own');
update reminders set time_zone = 'Not/AZone';
select is(pg_temp.claimed(), 1, 'an unknown zone does not stop reminders');
select pg_temp.again();
select is(pg_temp.claimed(mail => false), 0, 'no email when none can be sent');
update reminders set push = true;
select is(pg_temp.claimed(mail => false), 0, 'nor a push without a browser to send it to');
insert into push_subscriptions values ('https://fcm.googleapis.com/fcm/send/2', '00000000-0000-4000-a000-0000000000a1', repeat('a', 87), repeat('b', 22));
-- A crowded day: 60 sessions, all but the last logged, among many other activities.
update planned_workouts set deleted_at = now();
insert into planned_workouts (athlete_id, id, day, body)
  select '00000000-0000-4000-a000-0000000000a1', 'p' || lpad(n::text, 3, '0'), '2026-12-01', '{"sport": "bike"}' from generate_series(1, 60) n;
insert into activities (athlete_id, id, day, body)
  select '00000000-0000-4000-a000-0000000000a1', 'y' || n, '2026-12-01',
    case when n <= 59 then jsonb_build_object('matchedWorkoutId', 'p' || lpad(n::text, 3, '0')) else '{}' end from generate_series(1, 200) n;
select is((select jsonb_array_length(sessions) from claim_reminders('00000000-0000-4000-a000-00000000000f', true, pg_temp.at())), 1,
  'the one session left is found behind any number of logged ones');
select pg_temp.again();
insert into activities (athlete_id, id, day, body) values ('00000000-0000-4000-a000-0000000000a1', 'z', '2026-12-01', '{"matchedWorkoutId": "p060"}');
select is(pg_temp.claimed(), 0, 'and none is left once it is logged');
update activities set deleted_at = now() where id = 'z';
-- One person fills their day with rubbish: everyone else still hears.
insert into reminders (user_id, email) values ('00000000-0000-4000-a000-0000000000b1', true);
insert into planned_workouts (athlete_id, id, day, body)
  select '00000000-0000-4000-a000-0000000000b1', 'big' || n, '2026-12-01',
    jsonb_build_object('sport', repeat('x', 200000), 'plannedDurationS', '{}'::jsonb) from generate_series(1, 40) n;
select is((select max(length(sessions::text)) < 400 and count(*) = 2 from claim_reminders('00000000-0000-4000-a000-00000000000f', true, pg_temp.at())),
  true, 'an oversized day is cut down and stops nobody');
select pg_temp.again();
-- 299 emails went out in the last 24 hours. A1 was reminded yesterday, B1 never.
delete from private.reminder_emails;
insert into private.reminder_emails select pg_temp.at() - interval '1 hour' from generate_series(1, 299);
update reminders set sent_on = '2026-11-30' where user_id = '00000000-0000-4000-a000-0000000000a1';
select is((select jsonb_object_agg(right(user_id::text, 2), jsonb_build_array(push, email)) from claim_reminders('00000000-0000-4000-a000-00000000000f', true, pg_temp.at())),
  '{"a1": [true, null], "b1": [false, "b1@example.test"]}'::jsonb, 'the last email goes to who waited longest; the push still goes');

-- A1 took back the health agreement, and their reminder was somehow left on.
delete from private.reminder_emails;
set local session_replication_role = replica;
insert into consents (user_id, purpose, granted, text_version) values ('00000000-0000-4000-a000-0000000000a1', 'health_data', false, '2026-11');
select pg_temp.again();
set local session_replication_role = origin;
select is((select array_agg(right(user_id::text, 2)) from claim_reminders('00000000-0000-4000-a000-00000000000f', true, pg_temp.at())), array['b1'],
  'nobody is reminded once they took the agreement back');

select * from finish();
rollback;
