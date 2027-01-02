# AGENTS.md

Handoff notes for anyone (human or agent) working on this repo.

## Branches (since 2026-11-28)

- `dev` is the default branch. Branch from `origin/dev` and open PRs into `dev` (`gh pr create --base dev`).
- `main` is prod: GitHub Pages builds distropicker.com from it, so a merge to `main` is a deploy. A release is a PR from `dev` into `main`, merged with a merge commit.
- Both branches are protected by the ruleset "Protect dev and prod": no deletion, no force push, changes only through a PR. PRs into `dev`/`main` run the node tests via `.github/workflows/tests.yml` (there is no deploy workflow).
- Nothing else lives on GitHub: delete a feature branch once its PR is merged (`gh pr merge --delete-branch`). Never pass `--delete-branch` on a release PR (`dev` into prod): its head branch is `dev`.

## What it is

DistroPicker: a quiz that recommends a Linux distro, plus Explore (distro cards), a Wiki of terms, an install guide and a community leaderboard with comments.

- Live at **https://distropicker.com** (`CNAME`).
- Hosted on GitHub Pages, built from `main` at `/` (no deploy workflow; the only Actions workflow runs the tests on PRs).
- Public repo, MIT license.

## Files

| File | What |
|---|---|
| `index.html` | The whole site: CSS, HTML and all JS inline. |
| `bgm.mp3` | Background music (mute button fixed at the bottom-left corner). |
| `favicon.png`, `preview.png` | Icon and social preview image. |
| `CNAME`, `robots.txt`, `sitemap.xml` | Pages domain and SEO. |
| `.mcp.json` | Supabase MCP server for this project (`wyhsdixvfnemobdvwiai`). |
| `supabase/migrations/` | Pending SQL fixes for the live Supabase project (see "Online features" below). **Not applied yet** — apply via the dashboard/CLI only after review. |
| `tests/` | Node tests (`node --test tests/*.test.js`); run on every PR via `.github/workflows/tests.yml`. |
| `.github/workflows/tests.yml` | PR workflow running the node tests. |

## Inside `index.html`

The main `<script>` near the bottom holds, in order:

- `wikiTerms` — Wiki entries and tooltip text.
- `quizQuestions` — 9 questions, `id` 1–9. Answers are stored as `answers[id] = value`.
- `distros` — the distro data (28 entries). Each has `base`, `immutable`, `release`, `desktop`, `difficulty`, `useCase`, `gpuSupport`, `laptopFriendly`, `ramRecommended`, `bootloader`, `brandColor`, etc.
- `supabaseClient` — Supabase client (publishable key, meant to be public). The CDN `<script>` is `defer`red, so the client is created in the `DOMContentLoaded` handler (deferred scripts run before that event); it stays `null` when the CDN is blocked. `supabaseInitSettled` is false until that handler has attempted creation; a distro modal rendered while the client is null shows "Loading comments…" (`distroModalCommentsSkipped`) and the startup handler refreshes an open modal once init settles when its comments query was skipped or it was rendered for a different user than the restored session (`distroModalRenderedUserId`), preserving any comment draft across the repaint like `submitComment()` does. Share hashes with valid answers recompute the result, and the OG/Twitter meta then names that recomputed distro, not the `r` slug.
- Startup: the main script sits at the end of `<body>`, so the offline sections (share hash, quiz, Explore, Wiki, nav, tooltips) render immediately at parse time — do not move them back into the `DOMContentLoaded` handler, the deferred Supabase script would delay first paint. Auth/votes/leaderboard init in the `DOMContentLoaded` handler.
- The signed-out Log In / Sign Up buttons are static HTML in `#authContainer` (identical to what `renderAuth()` renders when logged out) so first paint already has the final nav height; `renderAuth()` re-renders the container after the session check.
- Quiz: `renderQuestion`, `selectOption`, `showResults`, `generateExplanation`.
- Share links & compare (`// Share links & compare` … `// Share & compare UI`): `buildShareHash`/`parseShareHash` encode a result as `#r=<distro-slug>&a=<one base-36 option-index char per question, '-' = unanswered>`. On load, `applyShareHash()` validates the hash (slug whitelist against `distros`, answers against `quizQuestions` options — never injected as HTML), recomputes the result from valid answers, or falls back to showing just the `r` distro. The results page has a "Copy Share Link" button and, when at least one alternative exists, compare checkboxes (2–3 distros) that open `#compareModal` with a `compareRows()` table (base, release, desktop, difficulty, bootloader, GPU support, RAM). `applyShareHash()` activates the Quiz section (`activateSection('quiz')`, shared with the nav buttons); a distro-only hash clears `answers` so stale answers can't override the pinned distro, and the copied link uses `shareUrlBase()` — the page's own origin on HTTP(S), `https://distropicker.com/` on `file:` pages.
- **Scoring:** `calculateRecommendation()` adds points per distro for each answer (experience, device, GPU, RAM, immutable, base, desktop, release, use case) and picks the highest. Ties are broken by **score detail** (how many rules awarded points), then by the distro's `popularity` rank, then by name — never by array position. A missing answer (partial share link) counts as no preference and awards no points. `calculateAlternatives()` takes the first 3 distros with the same base or difficulty, padding with any other eligible distro when fewer than 3 match (padding prefers distros whose `useCase` includes the quiz answer). "Eligible" is the same hard filters as the pick, plus `matchesAlternativeFit`: beginners are not offered advanced distros, and laptop users are not offered `laptopFriendly: false` distros. Hard filters: `matchesImmutablePreference`, `matchesServerPreference`, `fitsRam`, `matchesGraphicsNeeds` and `matchesDesktopPreference` (only distros with `desktopStrict`, see the Omarchy gotcha). If the user asked for gaming and an immutable system, Bazzite is eligible, and the scored winner is not a gaming distro, the pick becomes Bazzite unless the user named a base other than Fedora.
- Leaderboard (`loadVotes`, `voteForDistro`, `renderLeaderboard`): one vote per user, changeable every 6 months.
- Distro modal with comments, auth, profile, passkeys, avatar upload.

## Online features (Supabase)

- Tables used: `votes`, `comments`, `profiles`; storage bucket `avatars`.
- Sign-in is username + password, or passkey (`signInWithPasskey`). Login looks up the profile by username, then signs in with `<user id>@distropicker.local`. Sign-up sends a random `@distropicker.local` email. Whatever maps that to the user id lives in Supabase, not in this repo.
- The database schema and security rules (RLS) also live only in Supabase. Use the MCP server in `.mcp.json` to look.
- Live status checked read-only on 2026-12-19: none of the migrations are applied yet (no comments→profiles FK, no `vote_counts` view); no case-variant duplicate usernames and all usernames/avatar URLs already pass the pending CHECKs. The H1 FK is named `comments_user_id_profiles_fkey` and found by its target table, because a comments table made with `references auth.users` already owns the default name `comments_user_id_fkey`.
- Database-side audit fixes (2026-12-07 deep audit) are written as additive, re-runnable SQL files in `supabase/migrations/`, each with a header saying what it does and how to roll back. They are **not applied** to the live project yet. The client code in `index.html` deliberately works both before and after they are applied (e.g. it still sends `username`/`voted_at`, which the server-side triggers then overwrite).

**Offline behaviour (PR #13):** if the Supabase script is blocked or fails, `supabaseClient` is `null`. The quiz, Explore, Wiki, navigation and tooltips render first; `initAuth` and `loadVotes` run afterwards inside their own `try` and skip Supabase when there's no client. The distro modal still opens without comments. Sign-in, vote and comment buttons still need Supabase (the static Log In / Sign Up buttons alert via `openAuthModal` when the client is null).

## Testing locally

- `tests/logic.test.js` slices code out of `index.html` by markers (`const wikiTerms`, `// Supabase`, `function restartQuiz`, `async function voteForDistro`, `// Form errors`, `// Close any open modal`), so keep those in place or update the test. `tests/share-compare.test.js` slices the share/compare helpers by the markers `// Share links & compare` and `// Share & compare UI` (plus `function capitalizeFirst` → `function escapeHtml`), so keep those in place too. Its result rendering test also uses `function needsNvidiaWarning` → `function restartQuiz` and `function capitalizeFirst` → `// Form errors`. `tests/quiz-coverage.test.js` (quiz tie-breaks, 216k-combo coverage, contrast helpers) slices `const wikiTerms` → `// Supabase`, `function matchesImmutablePreference` → `function restartQuiz`, and `function capitalizeFirst` → `// Form errors`. `tests/migrations.test.js` checks the SQL files in `supabase/migrations/`. `tests/modals.test.js` runs the modal close/focus code against small DOM fakes; it slices `// Close modal on click outside` → `// Div buttons`, `// Close any open modal` → end of script, and `function showModalEl` → `function hideModalEl`. Its comment and avatar tests also slice `let distroModalRequest` → `// Auth - Supabase` and `let avatarUploads` → `async function changePassword`. `tests/omarchy.test.js` (the Omarchy entry: fields, share link, the picks it may win) uses the `const wikiTerms` → `// Supabase`, `function matchesImmutablePreference` → `function restartQuiz`, share/compare and `function capitalizeFirst` → `function escapeHtml` slices.
- `tests/quiz-people.test.js` runs the real scoring code on 25 profiles. The shortlists were written before running the quiz. Review unexpected picks against the answers before changing a shortlist.
- Quiz, Explore and Wiki: just open `index.html` in a browser.
- With a server (needed for passkeys): `python3 -m http.server` (or `npx serve -l 8000`), then http://localhost:8000.
- Syntax check: pull the inline script out and run `node --check` on it.
- Check scoring without a browser (prints distro count and the pick):

```bash
node -e '
const h=require("fs").readFileSync("index.html","utf8");
const js=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop()[1];
const data=js.slice(js.indexOf("const wikiTerms"),js.indexOf("// Supabase"));
const fn=js.slice(js.indexOf("function matchesImmutablePreference"),js.indexOf("function calculateAlternatives"));
const answers={1:"beginner",2:"laptop",3:"nvidia",4:"16gb",5:"no",6:"any",7:"any",8:"any",9:"gaming"};
console.log(new Function("answers",data+fn+"return [distros.length, calculateRecommendation().name]")(answers));'
```

Change `answers` (values come from `quizQuestions` options). This relies on the `// Supabase` comment right after the data.

## Rules

- Keep it one static `index.html`: no build step, no framework, no npm deps. Libraries load from a CDN with a pinned version (supabase-js is pinned).
- Escape anything user-written (usernames, comments) with `escapeHtml` before putting it in HTML.
- Clickable `div`s need `role="button"` and `tabindex="0"`; one global keydown handler turns Enter/Space into a click (PR #11). Escape closes all modals.
- Nothing that runs before the Supabase `try` in startup may call Supabase, or a blocked CDN blanks the page again.
- Keep the `<head>` loading pattern from the Lighthouse pass: preconnects to the CDNs (jsdelivr, fonts.googleapis.com, fonts.gstatic.com with `crossorigin`, the Supabase project origin); Google Fonts CSS via preload + `media="print"`/`onload` switch with a `noscript` fallback and the two latin woff2 files preloaded; the Supabase UMD script `defer`red. `#main-content` is a `<main>` landmark for the skip link.

## Gotchas from past PRs

- **#12 scoring bugs:** compare the **user's** answer to the distro field (it once checked `distro.release === 'semi'` alone, so every semi-rolling distro got +15). Treat `'any'` on either side as a match. The progress bar counts from question 1, not 0.
- **Graphics:** A named GPU must be in `gpuSupport` for both picks and alternatives. A missing answer or `none` means unknown. Qubes OS uses software rendering by default in app qubes, so `softwareRendering` keeps it out of gaming and creative results (see the [Qubes FAQ](https://www.qubes-os.org/faq/)). Chimera Linux is musl-only, so `musl` keeps it out of those same results: most proprietary games and creative apps need Flatpak or a container (see [Chimera's musl notes](https://chimera-linux.org/docs/configuration/musl)).
- **2026-12 quality pass scoring:** hard-ish penalties so bad picks can't win: beginner + advanced difficulty −200, beginner + intermediate −15, some experience + advanced −50, laptop + non-laptop-friendly distro −130, 4GB RAM + 16GB-recommended distro −150, manual NVIDIA setup (`nvidiaEase: 'manual'`) for beginner/some experience −35. Guarded by a 216k-combo sweep test in `tests/quiz-coverage.test.js`.
- Immutable preference answers are hard constraints: `yes` only recommends immutable distros, `no` only traditional distros, and `unsure` keeps the full pool. Server/headless only recommends distros marked for server use.
- Quiz question changes move keyboard focus to the new heading; section navigation returns to the top of the page. Background audio starts only after the user unmutes it.
- When adding a distro, fill every field the scoring reads, or it silently scores low.
- **Fact check 2026-12-22 (#47):** every distro field except `popularity` and `brandColor`, every Wiki term, result sentence and install step was checked, mostly against official pages; the table with sources is in the PR comments. What to keep in mind:
    - A sentence in `generateExplanation()` is printed for many distros, so it must be true for all of them.
    - `nvidiaEase`: `'auto'` = the driver is set up for you, `'manual'` = you do it yourself, unset = "some setup may be required". Ubuntu, Zorin OS, elementary OS, Vanilla OS, Manjaro, EndeavourOS, Garuda and Regata OS come close to `'auto'` but stay unset on purpose: that sentence is still true for them, and the +30 points move thousands of picks (Regata OS would push Linux Mint and Pop!_OS aside for NVIDIA beginners with 4GB). `'auto'` on purpose: Bazzite, Nobara, Pop!_OS, CachyOS, Tuxedo OS and Omarchy.
    - `needsOver4gb: true` = the published minimum exceeds 4GB (Bazzite and Qubes OS need 8GB, Ubuntu Desktop needs 6GB). `fitsRam()` keeps such a distro out of the pick and the alternatives for a 4GB PC.
    - Will change soon: TUXEDO OS moves from Ubuntu to Debian (early 2027) and openSUSE Tumbleweed gets a new installer (Agama, around the end of 2026).
- **Omarchy (added 2026-12-25, facts from omarchy.org, its manual, the 4.6 announcement and `omacom/omarchy` at v4.6.3):** Arch + Hyprland by DHH, installed from an ISO.
    - `desktop: 'minimal'`: the quiz's "Minimal/WM" option is "tiling window manager or bare minimum", which is what Hyprland is.
    - `desktopStrict: true` (only Omarchy has it): `matchesDesktopPreference` leaves the distro out of the pick **and** the alternatives for GNOME/KDE/XFCE answers; "No preference" or a missing answer keeps it. Without the flag Omarchy took 2,597 picks from people who asked for another desktop. For every other distro the desktop answer is only a score: a one-desktop distro can still win a different desktop answer (35,452 picks before Omarchy was added, e.g. Pop!_OS 3,378), so do not read "only matches the No preference answer" below as a filter.
    - `difficulty: 'advanced'` is what keeps it from beginners (the −200 rule); at `'intermediate'` it won 736 beginner picks. The manual calls it a "TUI-heavy, theme-delighted, tiling-window-managed system" that "can be an acquired taste", "Heavy on the terminal, definitely", and "not trying to be as familiar as possible".
    - `nvidiaEase: 'auto'`: the installer detects the GPU and installs open modules (Turing or newer) or the 580 driver (Maxwell/Pascal/Volta) itself; nothing older is packaged.
    - `bootloader: 'systemd-boot (UEFI) or Limine (BIOS)'` since 4.6; older installs still boot Limine. Secure Boot must be off to boot the installer USB, and can be switched on after the install.
    - `ramRecommended: '8gb'` has no official number behind it: nothing on omarchy.org states one, and the repo's `install/hardware/low-memory.sh` sizes the desktop for 8 GiB.
    - `popularity: 28` and the last place in `distros` are on purpose: the lowest rank changes the fewest old picks (4,762 of 216,000; rank 15–25 would be 5,311, rank 1 6,125), and from the end of the array it never pushes another distro out of "You might also like" (before Solus it replaced Solus in 3,260 results). `tests/omarchy.test.js` guards the entry, its share link and these rules over all 216,000 answer sets.
    - `'Omarchy'` is in both `votes_distro_check` lists of the still unapplied `supabase/migrations/20261208020000_votes_server_side_rules.sql`; without it votes for Omarchy would be rejected once that runs.
- A `desktop` value outside the quiz options (Pop!_OS is `'cosmic'` since 24.04) only scores for the "No preference" answer. That's on purpose — except distros with `desktopMatches` (elementary OS `'pantheon'` also matches a GNOME answer). It is a score, not a filter: such a distro can still win a GNOME/KDE/XFCE answer on its other points (only `desktopStrict` holds a distro back, see the Omarchy gotcha).
- openSUSE-based distros (Tumbleweed, Regata OS) use `base: 'independent'`; the quiz has no openSUSE option. Regata OS uses `baseLabel` to show openSUSE. The three Fedora editions use `releaseLabel` for their roughly six-month cycle. Both labels are for display only.
- Distro links rot: Fedora's atomic desktops moved to `fedoraproject.org/atomic-desktops/…`, and `regataos.com` was taken over by a spam site (real one is `regataos.com.br`). Re-check links with `curl -L` now and then.
- Modal focus: `showModalEl` records the opener only when the modal is closed, so re-rendering an open modal (post/delete comment calls `showDistroModal` again) is safe. Don't remove that guard, or Esc sends focus to `<body>`.
- Console logs still say "DistroMatch" (old name).
- Votes: `loadVotes()` uses `votesLoadSeq` so only the newest read changes state (older ones return `null`); `voteForDistro` holds `voteInFlight` until its reload ends and applies the local fallback only when its reload returned `false`.
- Avatar uploads allow only PNG, JPEG, WebP and GIF because SVG can run scripts on the storage domain; `openAuthModal` shows an alert and returns when `supabaseClient` is null. `canVote()` and the "next vote" message both use `nextVoteDateFrom()` so they agree at month end.
- Accessibility hooks from round 4 (#23) — keep them working:
    - The skip link jumps to `#main-content` (a `<main>` element, so the page also has its main landmark).
    - `#quizAnnouncer` (aria-live) is filled by `showResults`.
    - `authAlert`/`profileAlert` (role="alert") are filled by `announceAuthError`/`announceProfileError` and cleared when the dialog opens or switches mode.
    - The progressbar's `aria-valuenow`/`aria-valuetext` are set in `renderQuestion` and `showResults`.
    - Vote buttons carry `aria-label="Vote for <name>"`.
- Modal close/focus (2026-12-19): a backdrop click closes a dialog only when the press also started on the backdrop (a text selection dragged out of the comment box must not close it), Escape is ignored while an IME is composing (`e.isComposing`), and the distro dialog opens focused on its title, not the comment textarea (that scrolled past the distro info and popped up the phone keyboard).
- Refreshing the open distro dialog (comment posted/deleted) goes through `showDistroModal` too, but skips the "Loading comments…" repaint and `showModalEl`: the repaint used to wipe a typed draft before it was saved, and the dialog jumped to its title. After an account change it does repaint at once, so one user's draft never lands in the next user's form.
- Tab focus trap (round 5): the global keydown handler keeps Tab inside the topmost open dialog, wrapping at the first/last focusable element via the pure `wrapFocusIndex()` (node-tested). Escape still closes dialogs, and the focus-return guard in `showModalEl`/`hideModalEl` stays untouched.
