-- Nothing new is kept of someone who took back the health data agreement (20261229100000_hold_the_line.sql).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(12);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-00000000000a', 'coach@example.test');
update profiles set role = 'coach' where id = '00000000-0000-4000-a000-00000000000a';
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-00000000000a", "role": "authenticated"}', true);
set local role authenticated;
insert into consents (user_id, purpose, granted, text_version) values ('00000000-0000-4000-a000-00000000000a', 'health_data', true, '2026-11');
select lives_ok($$insert into check_ins (athlete_id, id, day, body) values ('00000000-0000-4000-a000-00000000000a', 'ci-1', current_date - 1, '{}')$$, 'a coach who agreed logs a check-in');
insert into reminders (user_id, push, email) values ('00000000-0000-4000-a000-00000000000a', true, true);

insert into consents (user_id, purpose, granted, text_version) values ('00000000-0000-4000-a000-00000000000a', 'health_data', false, '2026-11');
select is((select push or email from reminders), false, 'taking it back stops the reminders');
select throws_ok($$insert into check_ins (athlete_id, id, day, body) values ('00000000-0000-4000-a000-00000000000a', 'ci-2', current_date, '{}')$$,
  '42501', null, 'a check-in sent late is refused');
select throws_ok($$update check_ins set body = '{"mood": 1}' where id = 'ci-1'$$, '42501', null, 'and so is a late change');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('activity-files', '00000000-0000-4000-a000-00000000000a/late.fit')$$,
  '42501', null, 'and a late file');
update reminders set push = true;
select is((select push from reminders), false, 'reminders cannot come back on');
select is((select count(*)::int from check_ins), 1, 'what was logged before stays');
select lives_ok($$update check_ins set deleted_at = now() where id = 'ci-1'$$, 'and can still be deleted');
update check_ins set body = '{"mood": 1}' where id = 'ci-1';
insert into check_ins (athlete_id, id, day, body, deleted_at) values ('00000000-0000-4000-a000-00000000000a', 'ci-4', current_date, '{"mood": 1}', now());
select is((select body from check_ins where id = 'ci-1'), '{}', 'a deleted record takes nothing new in');
select is((select body from check_ins where id = 'ci-4'), '{}', 'nor does one that arrives deleted');

insert into consents (user_id, purpose, granted, text_version) values ('00000000-0000-4000-a000-00000000000a', 'health_data', true, '2026-11');
select lives_ok($$insert into check_ins (athlete_id, id, day, body) values ('00000000-0000-4000-a000-00000000000a', 'ci-3', current_date, '{}')$$, 'agreeing again starts it again');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('activity-files', '00000000-0000-4000-a000-00000000000a/ok.fit')$$, 'files too');
select * from finish();
rollback;
