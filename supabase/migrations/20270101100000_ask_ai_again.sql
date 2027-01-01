-- A yes to AI counts only for the wording it was given to (docs/spec/ai.md).

-- The wording people agree to now: the same value as AI_CONSENT_VERSION (src/live/aiConsent.ts).
create function private.ai_wording() returns text
language sql immutable set search_path = '' as $$ select '2026-12-29' $$;

-- As before, and the athlete's latest answer must be a yes to that wording: an app left open since
-- before a change can still send a yes to the old one.
create or replace function public.ai_allowed(athlete uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_read_athlete(athlete)
     and public.has_consent(athlete, 'ai')
     and (
       select c.text_version from public.consents c
       where c.user_id = athlete and c.purpose = 'ai'
       order by c.at desc, c.id desc limit 1
     ) = private.ai_wording()
     and case
       when public.has_active_coach(athlete) then exists (
         select 1 from public.coach_athletes l join public.profiles c on c.id = l.coach_id
         where l.athlete_id = athlete and l.status = 'active' and l.ai_access and c.plan = 'premium'
       )
       else exists (select 1 from public.profiles p where p.id = athlete and p.plan = 'premium')
     end
$$;

-- Run this after the wording changes: everyone who agreed to another one is withdrawn. Their switch
-- goes off too, or the app would record it as a new yes.
create function private.ask_ai_again() returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.consents (user_id, purpose, granted, text_version)
  select l.user_id, 'ai', false, l.text_version
  from (
    select distinct on (c.user_id) c.user_id, c.granted, c.text_version
    from public.consents c where c.purpose = 'ai'
    order by c.user_id, c.at desc, c.id desc
  ) l
  where l.granted and l.text_version <> private.ai_wording();

  update public.settings s set body = jsonb_set(s.body, '{aiConsent}', 'false')
  where s.id = 'athlete' and s.body -> 'aiConsent' = 'true'
    and not coalesce((
      select c.granted from public.consents c
      where c.user_id = s.owner_id and c.purpose = 'ai'
      order by c.at desc, c.id desc limit 1
    ), false);
end $$;
revoke execute on function private.ai_wording(), private.ask_ai_again() from public;

select private.ask_ai_again();
