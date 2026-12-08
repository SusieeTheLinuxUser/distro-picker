-- Migration: case-insensitive unique usernames (audit H2)
--
-- What it does:
--   Creates a unique index on lower(username), so 'alice' and 'ALICE' can no longer both
--   exist. The login lookup is already case-insensitive (ILIKE), so with this index the
--   lookup can never return two rows and lock both users out of password login.
--   The existing case-sensitive unique index (profiles_username_key) is kept: the new
--   index is strictly stronger, so keeping the old one changes nothing.
--
-- Safe to re-run: create unique index if not exists.
--
-- PRE-CONDITION (run first, must return 0 rows):
--   select lower(username) as u, count(*) from public.profiles group by 1 having count(*) > 1;
--   If it returns rows, rename/merge those profiles first, otherwise this migration fails.
--
-- How to roll back:
--   drop index if exists public.profiles_username_lower_key;
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI after the
-- pre-condition check above.

create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username));
