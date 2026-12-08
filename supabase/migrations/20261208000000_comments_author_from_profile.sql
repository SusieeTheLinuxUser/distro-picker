-- Migration: fill comments.username from the author's profile on the server (audit H1)
--
-- What it does:
--   1. Adds an FK from public.comments.user_id to public.profiles(id) (ON DELETE CASCADE,
--      so a deleted user's comments go away with them).
--   2. Adds a BEFORE INSERT trigger on public.comments that overwrites new.username with
--      the username of the profile row for new.user_id. Clients can no longer attribute a
--      comment to someone else's name; the column stays, so existing reads keep working.
--      (After a rename, older comments keep the old name - only new comments follow.)
--
-- Safe to re-run: every statement is guarded (create or replace / existence checks).
--
-- How to roll back:
--   drop trigger if exists comments_username_from_profile on public.comments;
--   drop function if exists public.set_comment_username_from_profile();
--   alter table public.comments drop constraint if exists comments_user_id_fkey;
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI after checking the
-- pre-conditions below. Pre-condition: none (existing rows are untouched; the trigger only
-- fires on new inserts).

-- 1. Foreign key comments.user_id -> profiles.id
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'comments_user_id_fkey'
      and conrelid = 'public.comments'::regclass
  ) then
    alter table public.comments
      add constraint comments_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade;
  end if;
end $$;

-- 2. Trigger function: the stored author name always comes from the profile
create or replace function public.set_comment_username_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  profile_username text;
begin
  select p.username into profile_username
  from public.profiles p
  where p.id = new.user_id;

  -- Only fall back to the client-supplied value when no profile row exists (should not
  -- happen: handle_new_user creates the profile at sign-up, before any comment).
  if profile_username is not null then
    new.username := profile_username;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_comment_username_from_profile() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'comments_username_from_profile'
      and tgrelid = 'public.comments'::regclass
  ) then
    create trigger comments_username_from_profile
      before insert on public.comments
      for each row execute function public.set_comment_username_from_profile();
  end if;
end $$;
