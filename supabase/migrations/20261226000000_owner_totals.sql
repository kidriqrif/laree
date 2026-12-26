-- Totals for the owner (owner request, 2026-12-26): how many people use Laree, never who they are or
-- what they logged. The owner's assistant asks with a key of its own, so it never holds one that can
-- read a row. Without a key set (runbook, "Let the assistant read the totals") nobody gets an answer.
create table private.totals_key (
  one boolean primary key default true check (one),
  hash bytea not null
);

create function public.owner_totals(key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  -- A logged day is the athlete's own; Malaysia is the app's default zone. A later day is a typing mistake.
  today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  if not exists (
    select 1 from private.totals_key k where k.hash = sha256(convert_to(owner_totals.key, 'UTF8'))
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return (
    with trained as (
      select a.athlete_id, max(a.day) as last_day
      from public.activities a where a.deleted_at is null and a.day <= today group by 1
    )
    select jsonb_build_object(
      'athletes', (select count(*) from public.profiles p where p.role = 'athlete' and p.onboarded_at is not null),
      'coaches', (select count(*) from public.profiles p where p.role = 'coach' and p.onboarded_at is not null),
      'premium', (select count(*) from public.profiles p where p.plan = 'premium'),
      'joined_last_7_days', (select count(*) from public.profiles p
        where p.onboarded_at > now() - interval '7 days' and p.onboarded_at <= now()),
      'signed_up_but_never_finished_starting', (select count(*) from public.profiles p where p.onboarded_at is null),
      'athletes_who_logged_in_the_last_7_days', (select count(*) from trained t where t.last_day > today - 7),
      'athletes_who_logged_before_but_not_in_the_last_14_days',
        (select count(*) from trained t where t.last_day <= today - 14),
      'sessions_logged_last_7_days', (select count(*) from public.activities a
        where a.deleted_at is null and a.day > today - 7 and a.day <= today),
      'sessions_logged_the_7_days_before', (select count(*) from public.activities a
        where a.deleted_at is null and a.day > today - 14 and a.day <= today - 7),
      'open_invitations', (select count(*) from public.invitations i where i.accepted_at is null and i.expires_at > now()),
      'app_errors_last_7_days', (select count(*) from public.client_errors e where e.at > now() - interval '7 days')
    )
  );
end $$;
revoke execute on function public.owner_totals(text) from public, anon, authenticated;
grant execute on function public.owner_totals(text) to anon;
