-- A coach's nickname and photo for an athlete sit in the coach's own settings, out of reach of the
-- athlete's deletion. They go when the link ends, also when the athlete deletes their account.
create function private.forget_athlete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.settings s
  set body = s.body #- array['nicknames', old.athlete_id::text] #- array['photos', old.athlete_id::text]
  where s.owner_id = old.coach_id and s.id = 'coach'
    and (s.body #> array['nicknames', old.athlete_id::text] is not null or s.body #> array['photos', old.athlete_id::text] is not null);
  return null;
end $$;
create trigger coach_athletes_forget after update of status on public.coach_athletes
  for each row when (old.status = 'active' and new.status = 'ended') execute function private.forget_athlete();
create trigger coach_athletes_forget_deleted after delete on public.coach_athletes
  for each row execute function private.forget_athlete();

-- What a coach calls their athletes is not for the coach's own coach either.
alter policy docs_read on public.settings
  using (owner_id = (select auth.uid()) or (id <> 'coach' and public.is_coach_of(owner_id)));
