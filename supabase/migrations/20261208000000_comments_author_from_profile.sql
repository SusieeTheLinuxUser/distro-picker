-- Migration: fill comments.username from the author's profile on the server (audit H1)
--
-- What it does:
--   1. Adds an FK from public.comments.user_id to public.profiles(id) (ON DELETE CASCADE,
--      so a deleted user's comments go away with them), named comments_user_id_profiles_fkey.
--      It is skipped only when an FK to profiles already exists. (It must not reuse the
--      default name comments_user_id_fkey: a table created with
--      "user_id uuid references auth.users" already has an FK of that name, so a name
--      check would silently skip this step and the rollback would drop the auth.users FK.) It is added NOT VALID so the
--      install does not scan existing comments under a write-blocking lock; the
--      VALIDATE at the bottom of this file scans existing rows in its own statement and
--      can be deferred to a maintenance window (safe to re-run either way).
--   2. Adds a BEFORE INSERT OR UPDATE trigger on public.comments that overwrites
--      new.username with the username of the profile row for new.user_id, and forces
--      new.created_at to now(). Clients can no longer attribute a comment to someone
--      else's name or fake a created_at date (e.g. year 2999 to pin a comment on top);
--      the column stays, so existing reads keep working.
--      (After a rename, older comments keep the old name - only new comments follow.)
--
-- Safe to re-run: every statement is guarded (create or replace / existence checks).
--
-- How to roll back:
--   drop trigger if exists comments_username_from_profile on public.comments;
--   drop function if exists public.set_comment_username_from_profile();
--   alter table public.comments drop constraint if exists comments_user_id_profiles_fkey;
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI after checking the
-- pre-conditions below. Pre-condition for the FK: no orphaned comments (run the
-- VALIDATE statement, or: select count(*) from public.comments c
-- left join public.profiles p on p.id = c.user_id where p.id is null; must be 0).

-- 1. Foreign key comments.user_id -> profiles.id (NOT VALID: no existing-row scan here)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where contype = 'f'
      and conrelid = 'public.comments'::regclass
      and confrelid = 'public.profiles'::regclass
  ) then
    alter table public.comments
      add constraint comments_user_id_profiles_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade
      not valid;
  end if;
end $$;

-- Validate existing rows in a separate step (this one scans; run it in a maintenance
-- window if the table is large). Safe to re-run: re-validating is a no-op.
-- Validates whichever comments->profiles FK exists (step 1 skips adding one when an FK
-- to profiles already exists under another name).
do $$
declare
  fk text;
begin
  for fk in
    select conname from pg_constraint
    where contype = 'f'
      and conrelid = 'public.comments'::regclass
      and confrelid = 'public.profiles'::regclass
      and not convalidated
  loop
    execute format('alter table public.comments validate constraint %I', fk);
  end loop;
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
  -- created_at is always server-set, so a client cannot pin a comment on top with a
  -- far-future date (or reorder comments by editing the column).
  new.created_at := now();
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
      before insert or update on public.comments
      for each row execute function public.set_comment_username_from_profile();
  end if;
end $$;
