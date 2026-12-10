-- Migration: pin the avatars storage bucket to the file types and size the browser
-- already enforces (audit item 6)
--
-- What it does:
--   Updates the public "avatars" bucket so the server rejects uploads that the client
--   code in index.html already rejects in the browser: only PNG, JPEG, WebP and GIF
--   images, at most 5MB each (5 * 1024 * 1024 bytes). Without this, any signed-in user
--   could call the Storage API directly and store arbitrary file types or sizes in the
--   public bucket.
--
-- Safe to re-run: a plain UPDATE of the bucket row is idempotent.
--
-- How to roll back:
--   update storage.buckets
--     set allowed_mime_types = null, file_size_limit = null
--     where id = 'avatars';
--
-- NOT applied yet - review and apply via the Supabase dashboard / CLI after review.

do $$
begin
  if exists (select 1 from storage.buckets where id = 'avatars') then
    update storage.buckets
    set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif']::text[],
        file_size_limit = 5242880 -- 5MB, same as the browser check in handleAvatarFileSelect
    where id = 'avatars';
  end if;
end $$;
