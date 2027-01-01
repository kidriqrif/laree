-- A coach's groups sit beside their nicknames and photos, and go with the athlete in the same way.
create or replace function private.current_athletes_only() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k text;
begin
  foreach k in array array['nicknames', 'photos', 'groups'] loop
    if jsonb_typeof(new.body -> k) = 'object' then
      new.body := jsonb_set(new.body, array[k], coalesce((
        select jsonb_object_agg(e.key, e.value) from jsonb_each(new.body -> k) e
        where e.key = new.owner_id::text or exists (
          select 1 from public.coach_athletes l
          where l.coach_id = new.owner_id and l.status = 'active' and l.athlete_id::text = e.key)
      ), '{}'));
    end if;
  end loop;
  return new;
end $$;

create or replace function private.forget_athlete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.settings s set body = s.body
  where s.owner_id = old.coach_id and s.id = 'coach'
    and (s.body #> array['nicknames', old.athlete_id::text] is not null
      or s.body #> array['photos', old.athlete_id::text] is not null
      or s.body #> array['groups', old.athlete_id::text] is not null);
  return null;
end $$;
