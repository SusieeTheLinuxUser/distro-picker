-- Migration: validate the profile CHECK constraints added by
-- 20261209000000_profiles_username_format_avatar_https.sql (audit L9, follow-up)
--
-- What it does:
--   Runs the two VALIDATE CONSTRAINT statements for profiles_username_fmt_check and
--   profiles_avatar_url_https_check. This is a separate migration file on purpose: each
--   migration file commits in its own transaction, so the NOT VALID additions from the
--   previous file commit (releasing their lock) before these scans start. Run this file
--   in a maintenance window if public.profiles is large.
--
-- Safe to re-run: re-validating an already-valid constraint is a no-op.
--
-- PRE-CONDITION (same as the previous file, must return 0 rows):
--   select id, username from public.profiles where username !~ '\A[A-Za-z0-9_]{3,20}\z';
--   select id, avatar_url from public.profiles where avatar_url is not null and avatar_url !~ '\Ahttps://';
--
-- How to roll back:
--   nothing to undo here; to undo the constraints themselves, see the previous file's
--   rollback (drop the two constraints).
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI after the
-- previous migration and the pre-condition checks above.

alter table public.profiles validate constraint profiles_username_fmt_check;
alter table public.profiles validate constraint profiles_avatar_url_https_check;
