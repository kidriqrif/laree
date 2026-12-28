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
    -- Deleting stays possible, but a deleted record must not carry anything new in.
    if new.deleted_at is not null then
      new.body := '{}';
      return new;
    end if;
    raise exception 'This person no longer lets Laree keep their training' using errcode = '42501';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['planned_workouts', 'races', 'phases', 'thresholds', 'excuses', 'activity_notes',
    'flag_states', 'activities', 'check_ins', 'check_in_skips', 'badges', 'badge_seen', 'kudos', 'kudos_seen'] loop
    execute format('create trigger agreed before insert or update on public.%I
      for each row execute function private.refuse_withdrawn()', t);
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

-- The sender checks the agreement itself: a reminder turned on in the same moment as the withdrawal, or a
-- withdrawal from before these rules, may have left one on. Otherwise as in 20261228000000_reminders.sql.
create or replace function public.claim_reminders(p_key uuid, p_email boolean, p_now timestamptz default now())
returns table (user_id uuid, push boolean, email text, stop_key uuid, sessions jsonb, check_in boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  emails_left integer := 0;
begin
  if not exists (select 1 from private.push_keys k where k.job_key = p_key) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('laree.reminders', 0));
  delete from private.reminder_emails e where e.at <= p_now - interval '24 hours';
  if p_email then
    select greatest(0, 300 - count(*)) into emails_left from private.reminder_emails;
  end if;
  return query
  with here as (
    -- A zone name the database does not know must not stop everyone's reminders.
    select r.*, p_now at time zone coalesce(z.name, 'Asia/Kuala_Lumpur') as at_home
    from public.reminders r left join pg_catalog.pg_timezone_names z on z.name = r.time_zone
    where (r.push or r.email) and not private.health_withdrawn(r.user_id)
  ), due as (
    select h.user_id, h.sent_on, h.at_home::date as today, plan.sessions,
      h.push and exists (select 1 from public.push_subscriptions s where s.user_id = h.user_id) as can_push,
      h.email as wants_email,
      not exists (select 1 from public.check_ins c
        where c.athlete_id = h.user_id and c.day = h.at_home::date and c.deleted_at is null) as check_in
    from here h cross join lateral (
      -- The body is the app's own record, written by the person: take little of it and trust none of
      -- it, or one oversized day would stop everyone's reminders.
      select jsonb_agg(jsonb_build_object('sport', p.sport, 'seconds', p.seconds) order by p.n) as sessions
      from (
        select left(w.body ->> 'sport', 20) as sport, row_number() over (order by w.body -> 'order', w.id) as n,
          case when jsonb_typeof(w.body -> 'plannedDurationS') = 'number' then w.body -> 'plannedDurationS' end as seconds
        from (
          select x.id, x.body from public.planned_workouts x
          where x.athlete_id = h.user_id and x.day = h.at_home::date and x.deleted_at is null
            -- Not `not exists`: that may be planned as a join, which reads every activity's body.
            and (select a.id from public.activities a where a.athlete_id = x.athlete_id and a.deleted_at is null
              and a.body ->> 'matchedWorkoutId' is not null and left(a.body ->> 'matchedWorkoutId', 120) = x.id limit 1) is null
          order by x.id limit 20
        ) w
        order by n limit 5
      ) p
    ) plan
    where h.at_home::time >= h.send_at and h.at_home::time < h.send_at + interval '2 hours'
      and (h.sent_on is null or h.sent_on < h.at_home::date)
      and plan.sessions is not null
      -- Nobody is nudged to train on a day they are ill or injured.
      and not exists (select 1 from public.check_ins c
        where c.athlete_id = h.user_id and c.day = h.at_home::date and c.deleted_at is null and c.body ? 'unwell')
  ), ranked as (
    select d.*, d.wants_email
      and count(*) filter (where d.wants_email) over (order by d.sent_on nulls first, d.user_id) <= emails_left as can_email
    from due d
  ), chosen as (
    select * from ranked k where k.can_push or k.can_email order by k.sent_on nulls first, k.user_id limit 50
  ), sent as (
    update public.reminders r set sent_on = c.today
    from chosen c, auth.users u
    where r.user_id = c.user_id and u.id = c.user_id
    returning r.user_id, c.can_push, case when c.can_email then u.email::text end as address, r.stop_key, c.sessions, c.check_in
  ), counted as (
    insert into private.reminder_emails select p_now from sent s where s.address is not null
  )
  select * from sent;
end $$;
update public.reminders set push = false, email = false where (push or email) and private.health_withdrawn(user_id);
