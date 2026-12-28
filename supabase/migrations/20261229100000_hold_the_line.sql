-- Two promises the database keeps itself, because a device that was offline may still send old changes:
-- a coach's settings hold nicknames and photos of their current athletes only, and nothing new is
-- kept of someone who has taken back their agreement to Laree keeping health data.

create function private.current_athletes_only() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k text;
begin
  foreach k in array array['nicknames', 'photos'] loop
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
create trigger current_athletes before insert or update on public.settings
  for each row when (new.id = 'coach') execute function private.current_athletes_only();

-- The link has ended or is gone by now, so writing the record again drops what belonged to it.
create or replace function private.forget_athlete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.settings s set body = s.body
  where s.owner_id = old.coach_id and s.id = 'coach'
    and (s.body #> array['nicknames', old.athlete_id::text] is not null or s.body #> array['photos', old.athlete_id::text] is not null);
  return null;
end $$;

-- Has this person taken the agreement back? Never having been asked is not a withdrawal.
create function private.health_withdrawn(person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select not c.granted from public.consents c
    where c.user_id = person and c.purpose = 'health_data'
    order by c.at desc, c.id desc limit 1
  ), false)
$$;

create function private.refuse_withdrawn() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.health_withdrawn(new.athlete_id) then
    raise exception 'This person no longer lets Laree keep their training' using errcode = '42501';
  end if;
  return new;
end $$;
-- Deleting (deleted_at) stays possible.
do $$
declare t text;
begin
  foreach t in array array['planned_workouts', 'races', 'phases', 'thresholds', 'excuses', 'activity_notes',
    'flag_states', 'activities', 'check_ins', 'check_in_skips', 'badges', 'badge_seen', 'kudos', 'kudos_seen'] loop
    execute format('create trigger agreed before insert or update on public.%I
      for each row when (new.deleted_at is null) execute function private.refuse_withdrawn()', t);
  end loop;
end $$;

-- The original files are health data too. Only about the caller, so it tells nobody about anyone else.
create function public.my_health_withdrawn() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.health_withdrawn((select auth.uid()))
$$;
revoke execute on function public.my_health_withdrawn() from public, anon;
grant execute on function public.my_health_withdrawn() to authenticated;
do $$
begin
  if to_regclass('storage.objects') is not null then
    execute $p$
      create policy activity_files_agreed on storage.objects as restrictive for insert to authenticated
        with check (bucket_id <> 'activity-files' or not (select public.my_health_withdrawn()))$p$;
    execute $p$
      create policy activity_files_agreed_replace on storage.objects as restrictive for update to authenticated
        using (true) with check (bucket_id <> 'activity-files' or not (select public.my_health_withdrawn()))$p$;
  end if;
end $$;

-- Reminders stop in the same step as the agreement, and cannot come back on without it.
create function private.quiet_withdrawn() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.health_withdrawn(new.user_id) then
    new.push := false;
    new.email := false;
  end if;
  return new;
end $$;
create trigger agreed before insert or update on public.reminders
  for each row execute function private.quiet_withdrawn();
create function private.stop_reminders() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.reminders set push = false, email = false where user_id = new.user_id;
  return null;
end $$;
create trigger withdrawn_reminders after insert on public.consents
  for each row when (new.purpose = 'health_data' and not new.granted) execute function private.stop_reminders();
