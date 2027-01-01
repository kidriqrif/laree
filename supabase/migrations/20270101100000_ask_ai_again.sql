-- A yes to AI counts only for the wording it was given to (docs/spec/ai.md). Run this with the new
-- AI_CONSENT_VERSION (src/live/aiConsent.ts) whenever the wording changes: everyone who agreed to
-- another one is withdrawn. Their switch goes off too, or the app would record it as a new yes.
create function private.ask_ai_again(wording text) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.consents (user_id, purpose, granted, text_version)
  select l.user_id, 'ai', false, l.text_version
  from (
    select distinct on (c.user_id) c.user_id, c.granted, c.text_version
    from public.consents c where c.purpose = 'ai'
    order by c.user_id, c.at desc, c.id desc
  ) l
  where l.granted and l.text_version <> wording;

  update public.settings s set body = jsonb_set(s.body, '{aiConsent}', 'false')
  where s.id = 'athlete' and s.body -> 'aiConsent' = 'true'
    and not coalesce((
      select c.granted from public.consents c
      where c.user_id = s.owner_id and c.purpose = 'ai'
      order by c.at desc, c.id desc limit 1
    ), false);
end $$;
revoke execute on function private.ask_ai_again(text) from public;

select private.ask_ai_again('2026-12-29');
