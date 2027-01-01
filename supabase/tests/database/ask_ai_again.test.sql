-- A yes to an older AI wording does not carry over (20270101100000_ask_ai_again.sql).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'old@example.test'),
  ('00000000-0000-4000-a000-00000000000b', 'new@example.test');
insert into consents (user_id, purpose, granted, text_version, at) values
  ('00000000-0000-4000-a000-00000000000a', 'health_data', true, '2026-11', now() - interval '1 day'),
  ('00000000-0000-4000-a000-00000000000a', 'ai', true, '2026-12', now() - interval '1 day'),
  ('00000000-0000-4000-a000-00000000000b', 'health_data', true, '2026-11', now() - interval '1 day'),
  ('00000000-0000-4000-a000-00000000000b', 'ai', true, '2026-12', now() - interval '2 days'),
  ('00000000-0000-4000-a000-00000000000b', 'ai', true, '2026-12-29', now() - interval '1 day');
insert into settings (owner_id, id, body) values
  ('00000000-0000-4000-a000-00000000000a', 'athlete', '{"aiConsent": true, "theme": "dark"}'),
  ('00000000-0000-4000-a000-00000000000b', 'athlete', '{"aiConsent": true}');

select private.ask_ai_again();
select is((select granted from consents where user_id = '00000000-0000-4000-a000-00000000000a' and purpose = 'ai' order by at desc, id desc limit 1),
  false, 'a yes to older wording is withdrawn');
select is((select body from settings where owner_id = '00000000-0000-4000-a000-00000000000a'), '{"aiConsent": false, "theme": "dark"}'::jsonb,
  'their switch goes off, and nothing else changes');
select is((select count(*)::int from consents where user_id = '00000000-0000-4000-a000-00000000000b' and purpose = 'ai' and not granted),
  0, 'a yes to the current wording stays');
select is((select body ->> 'aiConsent' from settings where owner_id = '00000000-0000-4000-a000-00000000000b'), 'true', 'and so does the switch');

update profiles set plan = 'premium';
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-00000000000b", "role": "authenticated"}', true);
select is(ai_allowed('00000000-0000-4000-a000-00000000000b'), true, 'a yes to the current wording lets AI run');
insert into consents (user_id, purpose, granted, text_version) values ('00000000-0000-4000-a000-00000000000b', 'ai', true, '2026-12');
select is(ai_allowed('00000000-0000-4000-a000-00000000000b'), false, 'a late yes to older wording does not');

select * from finish();
rollback;
