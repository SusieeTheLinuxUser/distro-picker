-- Migration: public aggregate vote counts (audit L14)
--
-- What it does:
--   Creates a view public.vote_counts (distro, vote count) and grants SELECT on it to
--   anon/authenticated, so page views read the aggregate instead of every vote row.
--   The client (loadVotes) uses the view when it exists and falls back to reading
--   votes.select('*') until this migration is applied; a user's own vote is always read
--   with .eq('user_id', <own id>).
--
--   Note: the view is owned by the migration runner, so it bypasses RLS on votes. That
--   is fine while the votes SELECT policy is public (true); if that policy is ever
--   tightened, recreate the view with `with (security_invoker = true)`.
--
-- Safe to re-run: create or replace view + idempotent grant.
--
-- How to roll back:
--   drop view if exists public.vote_counts;
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI.

create or replace view public.vote_counts as
  select distro, count(*)::int as votes
  from public.votes
  group by distro;

grant select on public.vote_counts to anon, authenticated;
