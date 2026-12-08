-- Migration: server-side vote rules (audit M1)
--
-- What it does:
--   1. BEFORE INSERT OR UPDATE trigger on public.votes:
--        - new.voted_at is always set to now() by the database (clients can no longer
--          send an arbitrary date), and
--        - an UPDATE is rejected while the previous vote is younger than 6 months
--          (error message starts with 'VOTE_TOO_SOON', which the client maps to the
--          "you can vote again on ..." message).
--   2. CHECK constraint restricting votes.distro to the 27 known distro names, so
--      arbitrary strings are no longer stored (and silently never counted).
--
-- Safe to re-run: every statement is guarded (create or replace / existence checks).
--
-- PRE-CONDITION for the CHECK constraint (run first, must return 0 rows):
--   select distinct distro from public.votes where distro not in (
--     'Fedora Silverblue','Ubuntu','Linux Mint','Manjaro','EndeavourOS','Pop!_OS',
--     'Fedora Workstation','Arch Linux','Debian','NixOS','openSUSE Tumbleweed','Zorin OS',
--     'Garuda Linux','Fedora Kinoite','elementary OS','CachyOS','Nobara','Bazzite',
--     'Vanilla OS','Tuxedo OS','Solus','KDE neon','Chimera Linux','MX Linux',
--     'Regata OS','Void Linux','Qubes OS'
--   );
--   Delete or fix those rows first, otherwise adding the constraint fails.
--
-- How to roll back:
--   drop trigger if exists votes_enforce_rules on public.votes;
--   drop function if exists public.enforce_vote_rules();
--   alter table public.votes drop constraint if exists votes_distro_check;
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI after the
-- pre-condition check above.

-- 1. Trigger function
create or replace function public.enforce_vote_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- The server owns the timestamp.
  new.voted_at := now();

  -- One vote per 6 months: a change is only allowed once the previous vote is older.
  if tg_op = 'UPDATE'
     and old.voted_at is not null
     and old.voted_at > now() - interval '6 months' then
    raise exception
      'VOTE_TOO_SOON: you can change your vote again on %',
      (old.voted_at + interval '6 months')::date;
  end if;

  return new;
end;
$$;

revoke execute on function public.enforce_vote_rules() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'votes_enforce_rules'
      and tgrelid = 'public.votes'::regclass
  ) then
    create trigger votes_enforce_rules
      before insert or update on public.votes
      for each row execute function public.enforce_vote_rules();
  end if;
end $$;

-- 2. Only known distro names can be voted for
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'votes_distro_check'
      and conrelid = 'public.votes'::regclass
  ) then
    alter table public.votes add constraint votes_distro_check
      check (distro in (
        'Fedora Silverblue','Ubuntu','Linux Mint','Manjaro','EndeavourOS','Pop!_OS',
        'Fedora Workstation','Arch Linux','Debian','NixOS','openSUSE Tumbleweed','Zorin OS',
        'Garuda Linux','Fedora Kinoite','elementary OS','CachyOS','Nobara','Bazzite',
        'Vanilla OS','Tuxedo OS','Solus','KDE neon','Chimera Linux','MX Linux',
        'Regata OS','Void Linux','Qubes OS'
      ));
  end if;
end $$;
