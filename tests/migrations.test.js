'use strict';

// Guards for the SQL files in supabase/migrations/: each one must be additive and safe
// to re-run (idempotent constructs only), and must carry a header saying what it does,
// that it is NOT applied to the live project yet, and how to roll it back.
// Run with: node --test tests/
// Node built-ins only. No npm, no dependencies.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'supabase', 'migrations');

function migrationFiles() {
  return fs.readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort();
}

test('supabase/migrations contains the pending audit-fix SQL files', () => {
  const files = migrationFiles();
  for (const expected of [
    '20261208000000_comments_author_from_profile.sql',      // H1: comment author from profile
    '20261208010000_profiles_username_case_insensitive_unique.sql', // H2: case-insensitive unique usernames
    '20261208020000_votes_server_side_rules.sql',            // M1: 6-month vote rule + known distros
    '20261208030000_comments_body_length_limit.sql'          // M3: comment body length check
  ]) {
    assert.ok(files.includes(expected), `missing migration ${expected}`);
  }
});

test('every migration is idempotent and documents what it does and how to roll back', () => {
  const files = migrationFiles();
  assert.ok(files.length > 0, 'no migrations found');
  for (const f of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    assert.match(sql.slice(0, 600), /^--/m, `${f}: no header comment at the top`);
    assert.match(sql, /what it does/i, `${f}: header does not say what it does`);
    assert.match(sql, /roll\s*back/i, `${f}: no rollback instructions`);
    assert.match(sql, /not applied yet/i, `${f}: must state it is not applied to the live DB yet`);
    // Safe to re-run: only idempotent constructs (create or replace / if not exists /
    // guarded DO blocks / validate constraint, which is a no-op when already valid).
    assert.match(sql, /create or replace|if not exists|do \$\$|validate constraint/i, `${f}: no idempotent construct found`);
    // Additive only: never drops a table/database/schema (rollback hints live in comments).
    assert.doesNotMatch(sql, /^\s*drop\s+(table|database|schema)\b/im, `${f}: drops a table/database/schema`);
    assert.doesNotMatch(sql, /^\s*truncate\b/im, `${f}: truncates`);
  }
});

test('H1 comments->profiles FK does not collide with a default comments_user_id_fkey to auth.users', () => {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, '20261208000000_comments_author_from_profile.sql'), 'utf8');
  const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  // A comments table created with "user_id uuid references auth.users" already has an FK
  // named comments_user_id_fkey: checking by that name would skip the profiles FK, and the
  // rollback would drop the auth.users FK.
  assert.doesNotMatch(code, /\bcomments_user_id_fkey\b/, 'SQL still uses the default FK name comments_user_id_fkey');
  assert.match(code, /confrelid\s*=\s*'public\.profiles'::regclass/, 'existence check must look for an FK to profiles, not a name');
  assert.match(sql, /drop constraint if exists comments_user_id_profiles_fkey/, 'rollback must drop only the new FK');
  // An FK to profiles under another name makes step 1 skip; a VALIDATE by the new name would then fail.
  assert.doesNotMatch(code, /^\s*alter table public\.comments validate constraint comments_user_id_profiles_fkey/m, 'VALIDATE must not assume the new FK name exists');
});

test('dollar-quote delimiters are never a lone $ (do $$ ... end $$;)', () => {
  for (const f of migrationFiles()) {
    const code = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8')
      .split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
    assert.doesNotMatch(code, /(?<!\$)\$(?!\$)/, `${f}: lone "$" (broken dollar quote)`);
  }
});
