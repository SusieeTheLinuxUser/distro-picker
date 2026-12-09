-- Migration: server-side profile field validation (audit L9)
--
-- What it does:
--   1. CHECK constraint so public.profiles.username matches the client rule
--      ^[A-Za-z0-9_]{3,20}$ (the rule was previously enforced only in the browser).
--   2. CHECK constraint so avatar_url is either NULL or an https:// URL (blocks
--      http:// tracking URLs set through the API). The client (saveProfile) now also
--      validates the scheme before submitting and shows an https-specific error.
--   Both are added NOT VALID so installing them does not scan existing rows under a
--   write-blocking lock. New writes are constrained immediately; existing rows are
--   validated by the FOLLOW-UP file 20261209000100_profiles_validate_constraints.sql,
--   which runs as its own migration (own transaction), so the additions commit before
--   the validation scans start.
--
-- Safe to re-run: guarded existence checks; re-validating is a no-op.
--
-- PRE-CONDITION (run first, must return 0 rows):
--   select id, username from public.profiles where username !~ '\A[A-Za-z0-9_]{3,20}\z';
--   select id, avatar_url from public.profiles where avatar_url is not null and avatar_url !~ '\Ahttps://';
--   Fix those rows first, otherwise the VALIDATE statements fail.
--
-- How to roll back:
--   alter table public.profiles drop constraint if exists profiles_username_fmt_check;
--   alter table public.profiles drop constraint if exists profiles_avatar_url_https_check;
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI after the
-- pre-condition checks above.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_username_fmt_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles add constraint profiles_username_fmt_check
      check (username ~ '\A[A-Za-z0-9_]{3,20}\z') not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_avatar_url_https_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles add constraint profiles_avatar_url_https_check
      check (avatar_url is null or avatar_url ~ '\Ahttps://') not valid;
  end if;
end $$;

-- Validation of existing rows lives in 20261209000100_profiles_validate_constraints.sql
-- (separate migration = separate transaction), so it can be deferred to a maintenance
-- window. Safe to re-run: re-validating an already-valid constraint is a no-op.
