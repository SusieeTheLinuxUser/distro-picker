-- Migration: server-side profile field validation (audit L9)
--
-- What it does:
--   1. CHECK constraint so public.profiles.username matches the client rule
--      ^[A-Za-z0-9_]{3,20}$ (the rule was previously enforced only in the browser).
--   2. CHECK constraint so avatar_url is either NULL or an https:// URL (blocks
--      http:// tracking URLs set through the API). The client (saveProfile) now also
--      validates the scheme before submitting and shows an https-specific error.
--   Both are added NOT VALID and validated by separate trailing VALIDATE statements,
--   so installing them does not scan existing rows under a write-blocking lock; new
--   writes are constrained immediately and validation can be deferred to a
--   maintenance window.
--
-- Safe to re-run: guarded existence checks; re-validating is a no-op.
--
-- PRE-CONDITION (run first, must return 0 rows):
--   select id, username from public.profiles where username !~ '^[A-Za-z0-9_]{3,20}$';
--   select id, avatar_url from public.profiles where avatar_url is not null and avatar_url !~ '^https://';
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
      check (username ~ '^[A-Za-z0-9_]{3,20}$') not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_avatar_url_https_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles add constraint profiles_avatar_url_https_check
      check (avatar_url is null or avatar_url ~ '^https://') not valid;
  end if;
end $$;

-- Validate existing rows in separate steps (these scan; run in a maintenance window
-- if profiles is large). Safe to re-run: re-validating is a no-op.
alter table public.profiles validate constraint profiles_username_fmt_check;
alter table public.profiles validate constraint profiles_avatar_url_https_check;
