-- Training reminders (owner request, 2026-12-28): once a day, on a day with a planned session that is
-- not logged yet, by push, by email or both. Everyone starts with none. The `reminders` Edge Function
-- sends them; a job here calls it every 5 minutes.

create table public.reminders (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  push boolean not null default false,
  email boolean not null default false,
  -- Local time. A reminder is at most two hours late, so none arrives at night.
  send_at time not null default '07:00' check (send_at between '05:00' and '21:00'),
  time_zone text not null default 'Asia/Kuala_Lumpur' check (char_length(time_zone) <= 60),
  -- Written by the sender only.
  sent_on date,
  -- In the email's unsubscribe address, so stopping needs no sign-in.
  stop_key uuid not null default gen_random_uuid() unique
);
alter table public.reminders enable row level security;
grant select (user_id, push, email, send_at, time_zone, sent_on), insert (user_id, push, email, send_at, time_zone),
  update (user_id, push, email, send_at, time_zone) on public.reminders to authenticated;
grant select, update on public.reminders to service_role;
create policy reminders_read on public.reminders for select to authenticated using (user_id = (select auth.uid()));
create policy reminders_add on public.reminders for insert to authenticated with check (user_id = (select auth.uid()));
create policy reminders_change on public.reminders for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- One row per browser that agreed to notifications. The server sends to `endpoint`, so only the
-- browsers' own push services are accepted.
create table public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) <= 1000 and endpoint ~
    '^https://([a-z0-9-]+\.google(apis)?\.com/(fcm|wp)/|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)/)'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default clock_timestamp()
);
create index push_subscriptions_user on public.push_subscriptions (user_id, created_at desc);
alter table public.push_subscriptions enable row level security;
grant select (endpoint, user_id, created_at), delete on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;
create policy push_subscriptions_read on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_subscriptions_remove on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- A shared device keeps its endpoint when another person signs in: the row moves to them. `owner` is who
-- asked: a request still on its way when someone else signed in must not give them the device.
create function public.save_push_subscription(owner uuid, endpoint text, p256dh text, auth text) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
begin
  if me is null or me <> owner then raise exception 'Not signed in as this person' using errcode = '42501'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (save_push_subscription.endpoint, me, save_push_subscription.p256dh, save_push_subscription.auth)
  on conflict on constraint push_subscriptions_pkey do update
    set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth, created_at = clock_timestamp();
  -- Ten devices are plenty; the oldest go first.
  delete from public.push_subscriptions s where s.user_id = me and s.endpoint not in (
    select k.endpoint from public.push_subscriptions k where k.user_id = me order by k.created_at desc limit 10);
end $$;

-- The key pair that signs push messages, and where the function lives. The function makes both the
-- first time someone turns reminders on, so there is nothing to set up. A backup does not carry them.
create table private.push_keys (
  one boolean primary key default true check (one),
  url text not null,
  vapid jsonb not null,
  -- The job shows it to the function, so a stranger cannot start a run.
  job_key uuid not null default gen_random_uuid()
);

-- One row per reminder email, without the person, to count the last 24 hours.
create table private.reminder_emails (at timestamptz not null);

create function public.push_keys(p_url text default null, p_vapid jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_vapid is not null then
    insert into private.push_keys (url, vapid) values (p_url, p_vapid) on conflict do nothing;
  end if;
  return (select k.vapid from private.push_keys k);
end $$;

-- Finds what a planned session was logged as. Cut to the length of an id: an index entry has a size
-- limit, and the body is the app's own record.
create index activities_matched on public.activities (athlete_id, left(body ->> 'matchedWorkoutId', 120))
  where deleted_at is null and body ->> 'matchedWorkoutId' is not null;

-- Who is due now. Each person is marked as sent before the message goes out: a failure loses one
-- reminder, never sends two. Emails stop at 300 in 24 hours: the mailbox allows about 500, and
-- sign-in codes use it too. Whoever has waited longest goes first, so a limit never leaves out the
-- same people every day.
create function public.claim_reminders(p_key uuid, p_email boolean, p_now timestamptz default now())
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
    where r.push or r.email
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

create function private.tick_reminders() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.reminders r where r.push or r.email) then
    perform net.http_post(url := k.url || '/functions/v1/reminders', body := '{"action": "run"}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-job-key', k.job_key), timeout_milliseconds := 120000)
    from private.push_keys k;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
    and exists (select 1 from pg_extension where extname = 'pg_cron') then
    create extension if not exists pg_net with schema extensions;
    perform cron.schedule('laree-reminders', '*/5 * * * *', 'select private.tick_reminders()');
    -- pg_cron keeps a row per run for ever.
    perform cron.schedule('laree-cron-log', '27 3 * * *',
      'delete from cron.job_run_details where end_time < now() - interval ''7 days''');
  end if;
end $$;

revoke execute on function public.save_push_subscription(uuid, text, text, text), public.push_keys(text, jsonb),
  public.claim_reminders(uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.save_push_subscription(uuid, text, text, text) to authenticated;
grant execute on function public.push_keys(text, jsonb), public.claim_reminders(uuid, boolean, timestamptz) to service_role;
