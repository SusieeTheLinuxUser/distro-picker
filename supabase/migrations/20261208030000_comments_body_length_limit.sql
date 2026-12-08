-- Migration: limit comment body length on the server (audit M3)
--
-- What it does:
--   Adds a CHECK constraint so public.comments.body must be 1..2000 characters.
--   The client also sets maxlength="2000" and limits reads to the newest 100 comments.
--
-- Safe to re-run: guarded existence check.
--
-- PRE-CONDITION (run first, must return 0 rows):
--   select id, char_length(body) from public.comments where char_length(body) < 1 or char_length(body) > 2000;
--   Truncate or delete those rows first, otherwise adding the constraint fails.
--
-- How to roll back:
--   alter table public.comments drop constraint if exists comments_body_len_check;
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI after the
-- pre-condition check above.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'comments_body_len_check'
      and conrelid = 'public.comments'::regclass
  ) then
    alter table public.comments add constraint comments_body_len_check
      check (char_length(body) between 1 and 2000);
  end if;
end $$;
