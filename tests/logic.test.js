'use strict';

// Logic tests for the inline quiz/scoring code in index.html.
// Run with: node --test tests/
// Node built-ins only. No npm, no dependencies.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const INDEX_HTML = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(INDEX_HTML, 'utf8');

// The main inline script is the last bare <script>...</script> block.
const scriptBlocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (scriptBlocks.length === 0) {
  throw new Error('no inline <script> block found in index.html');
}
const js = scriptBlocks[scriptBlocks.length - 1][1];

// Slice a region out of the inline script; fail loudly if a marker is missing
// (e.g. a renamed function), instead of silently testing the wrong code.
function sliceBetween(fromMarker, toMarker) {
  const from = js.indexOf(fromMarker);
  const to = js.indexOf(toMarker);
  if (from === -1) throw new Error(`marker not found in last <script> of index.html: ${JSON.stringify(fromMarker)}`);
  if (to === -1 || to < from) throw new Error(`marker not found (or out of order) after ${JSON.stringify(fromMarker)}: ${JSON.stringify(toMarker)}`);
  return js.slice(from, to);
}

// Same slicing as the AGENTS.md "Testing locally" snippet.
const dataSrc = sliceBetween('const wikiTerms', '// Supabase'); // wikiTerms, quizQuestions, distros
const scoringSrc = sliceBetween('function matchesImmutablePreference', 'function restartQuiz'); // matches*, calculateRecommendation, calculateAlternatives
const nextVoteDateSrc = sliceBetween('function nextVoteDateFrom', 'async function voteForDistro');
const escapeHtmlSrc = sliceBetween('function escapeHtml', '// Form errors');
const wrapFocusSrc = sliceBetween('function wrapFocusIndex', '// Close any open modal');

// Build the sliced code with its own `answers` object per call.
function loadLogic(answers) {
  return new Function(
    'answers',
    dataSrc + '\n' + scoringSrc + '\nreturn { distros, quizQuestions, calculateRecommendation, calculateAlternatives };'
  )(answers);
}

const nextVoteDateFrom = new Function(nextVoteDateSrc + '\nreturn nextVoteDateFrom;')();
const escapeHtml = new Function(escapeHtmlSrc + '\nreturn escapeHtml;')();
const wrapFocusIndex = new Function(wrapFocusSrc + '\nreturn wrapFocusIndex;')();

// A full, valid answer set (values taken from quizQuestions options).
const BASELINE = { 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '16gb', 5: 'no', 6: 'any', 7: 'any', 8: 'any', 9: 'gaming' };

const FULL_ANSWER_SETS = [
  { ...BASELINE },
  { 1: 'advanced', 2: 'desktop', 3: 'amd', 4: '8gb', 5: 'yes', 6: 'arch', 7: 'kde', 8: 'rolling', 9: 'development' },
  { 1: 'intermediate', 2: 'both', 3: 'intel', 4: '4gb', 5: 'yes', 6: 'independent', 7: 'minimal', 8: 'semi', 9: 'creative' },
  { 1: 'some', 2: 'laptop', 3: 'none', 4: '16gb', 5: 'no', 6: 'fedora', 7: 'gnome', 8: 'stable', 9: 'daily' }
];

test('data sanity: distros have every field the scoring reads, names unique, question ids 1..9', () => {
  const { distros, quizQuestions } = loadLogic({ ...BASELINE });

  assert.ok(distros.length > 0, 'distros array is empty');
  for (const d of distros) {
    assert.equal(typeof d.name, 'string', `name missing on ${JSON.stringify(d.name)}`);
    assert.equal(typeof d.base, 'string', `base missing on ${d.name}`);
    assert.equal(typeof d.immutable, 'boolean', `immutable not boolean on ${d.name}`);
    assert.equal(typeof d.release, 'string', `release missing on ${d.name}`);
    assert.equal(typeof d.desktop, 'string', `desktop missing on ${d.name}`);
    assert.equal(typeof d.difficulty, 'string', `difficulty missing on ${d.name}`);
    assert.ok(Array.isArray(d.useCase) && d.useCase.length > 0, `useCase not a non-empty array on ${d.name}`);
    assert.ok(Array.isArray(d.gpuSupport) && d.gpuSupport.length > 0, `gpuSupport not a non-empty array on ${d.name}`);
    assert.equal(typeof d.laptopFriendly, 'boolean', `laptopFriendly not boolean on ${d.name}`);
    assert.equal(typeof d.ramRecommended, 'string', `ramRecommended missing on ${d.name}`);
  }

  const names = distros.map(d => d.name);
  assert.equal(new Set(names).size, names.length, 'duplicate distro names');

  assert.deepEqual(quizQuestions.map(q => q.id), [1, 2, 3, 4, 5, 6, 7, 8, 9], 'quiz question ids are not 1..9');
  for (const q of quizQuestions) {
    assert.ok(q.options.length > 0 && q.options.every(o => typeof o.value === 'string'), `question ${q.id} has no valid options`);
  }
});

test('immutable=yes is a hard constraint: pick and all alternatives are immutable', () => {
  for (const base of FULL_ANSWER_SETS) {
    const answers = { ...base, 5: 'yes' };
    const { calculateRecommendation, calculateAlternatives } = loadLogic(answers);
    const pick = calculateRecommendation();
    assert.ok(pick && typeof pick === 'object', `no pick for answers ${JSON.stringify(answers)}`);
    assert.equal(pick.immutable, true, `pick ${pick.name} is not immutable for 5:'yes' (${JSON.stringify(answers)})`);
    for (const alt of calculateAlternatives(pick)) {
      assert.equal(alt.immutable, true, `alternative ${alt.name} is not immutable for 5:'yes'`);
    }
  }
});

test("immutable=no is a hard constraint: pick and all alternatives are traditional", () => {
  for (const base of FULL_ANSWER_SETS) {
    const answers = { ...base, 5: 'no' };
    const { calculateRecommendation, calculateAlternatives } = loadLogic(answers);
    const pick = calculateRecommendation();
    assert.ok(pick && typeof pick === 'object', `no pick for answers ${JSON.stringify(answers)}`);
    assert.equal(pick.immutable, false, `pick ${pick.name} is immutable for 5:'no' (${JSON.stringify(answers)})`);
    for (const alt of calculateAlternatives(pick)) {
      assert.equal(alt.immutable, false, `alternative ${alt.name} is immutable for 5:'no'`);
    }
  }
});

test("server use case is a hard constraint: pick and all alternatives have useCase 'server'", () => {
  const sets = [
    { ...BASELINE, 5: 'unsure', 9: 'server' },
    { ...BASELINE, 5: 'yes', 9: 'server' },
    { ...BASELINE, 5: 'no', 9: 'server' }
  ];
  for (const answers of sets) {
    const { calculateRecommendation, calculateAlternatives } = loadLogic(answers);
    const pick = calculateRecommendation();
    assert.ok(pick && typeof pick === 'object', `no pick for answers ${JSON.stringify(answers)}`);
    assert.ok(pick.useCase.includes('server'), `pick ${pick.name} lacks server useCase for 9:'server'`);
    for (const alt of calculateAlternatives(pick)) {
      assert.ok(alt.useCase.includes('server'), `alternative ${alt.name} lacks server useCase for 9:'server'`);
    }
  }
});

test("NVIDIA answer: pick's gpuSupport includes 'nvidia'", () => {
  const { calculateRecommendation } = loadLogic({ ...BASELINE, 3: 'nvidia' });
  const pick = calculateRecommendation();
  assert.ok(pick.gpuSupport.includes('nvidia'), `pick ${pick.name} does not support nvidia`);
});

test("base preference: with 6:'arch' the pick has base 'arch'", () => {
  const { calculateRecommendation } = loadLogic({ ...BASELINE, 6: 'arch' });
  const pick = calculateRecommendation();
  assert.equal(pick.base, 'arch', `pick ${pick.name} has base ${pick.base}, expected 'arch'`);
});

test('alternatives: never include the pick, length 3, no duplicates', () => {
  const { calculateRecommendation, calculateAlternatives } = loadLogic({ ...BASELINE });
  const pick = calculateRecommendation();
  const alts = calculateAlternatives(pick);
  assert.equal(alts.length, 3, `expected 3 alternatives, got ${alts.length}`);
  assert.ok(!alts.some(a => a.name === pick.name), 'alternatives include the pick');
  assert.equal(new Set(alts.map(a => a.name)).size, alts.length, 'duplicate alternatives');
});

test('sweep: every option value of every question returns a distro without throwing', () => {
  const { quizQuestions } = loadLogic({ ...BASELINE });
  let combos = 0;
  for (const q of quizQuestions) {
    for (const opt of q.options) {
      combos++;
      const answers = { ...BASELINE, [q.id]: opt.value };
      const { distros, calculateRecommendation } = loadLogic(answers);
      let pick;
      assert.doesNotThrow(() => { pick = calculateRecommendation(); }, `threw for q${q.id}=${opt.value}`);
      assert.ok(pick && typeof pick.name === 'string', `no distro returned for q${q.id}=${opt.value}`);
      assert.ok(distros.some(d => d.name === pick.name), `pick ${pick.name} is not in distros (q${q.id}=${opt.value})`);
    }
  }
  assert.ok(combos > 0, 'sweep ran zero combinations');
});

test('nextVoteDateFrom: 2026-01-15 -> July 15 2026 (6 months later)', () => {
  const d = nextVoteDateFrom('2026-01-15T12:00:00');
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 6); // July
  assert.equal(d.getDate(), 15);
});

test('nextVoteDateFrom: 2026-08-31 -> Feb 28 2027 (clamps to month end, not March)', () => {
  const d = nextVoteDateFrom('2026-08-31T12:00:00');
  assert.equal(d.getFullYear(), 2027);
  assert.equal(d.getMonth(), 1); // February
  assert.equal(d.getDate(), 28);
});

test('escapeHtml escapes & < > " \'', () => {
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
});

test('wrapFocusIndex wraps forward/backward and returns -1 when empty', () => {
  assert.equal(wrapFocusIndex(3, 2, false), 0);
  assert.equal(wrapFocusIndex(3, 0, true), 2);
  assert.equal(wrapFocusIndex(0, 0, false), -1);
});

// escapeLike feeds ILIKE patterns in the login/sign-up/profile lookups, so a raw
// '%', '_' or '\' in a username must never reach PostgREST as a wildcard/escape.
const escapeLike = new Function(
  sliceBetween('function escapeLike', 'let authGeneration') + '\nreturn escapeLike;'
)();

test('escapeLike neutralizes ILIKE wildcards and the escape character', () => {
  assert.equal(escapeLike('plainname'), 'plainname');
  assert.equal(escapeLike('a_b%c\\d'), 'a\\_b\\%c\\\\d');
  assert.equal(escapeLike('%_\\'), '\\%\\_\\\\');
  assert.equal(escapeLike('*'), '*'); // '*' is not a PostgREST wildcard, left alone
  // No unescaped wildcard survives: every % or _ in the output is preceded by a backslash.
  const out = escapeLike('%%__\\\\');
  assert.ok(out.replace(/\\[%_\\]/g, '').indexOf('%') === -1 && out.replace(/\\[%_\\]/g, '').indexOf('_') === -1,
    `unescaped wildcard left in ${JSON.stringify(out)}`);
});

// canVote + nextVoteDateFrom: the vote gate, sliced with its closure state as params.
const voteGateSrc = sliceBetween('function canVote', 'async function voteForDistro');
function canVoteWith(currentUser, votesLoaded, lastVote) {
  const canVote = new Function('currentUser', 'votesLoaded', 'lastVote', voteGateSrc + '\nreturn canVote;')(currentUser, votesLoaded, lastVote);
  return canVote();
}

test('canVote: false without a user or before votes loaded, 6-month gate otherwise', () => {
  const user = { id: 'u1', username: 'alice' };
  assert.equal(canVoteWith(null, true, null), false, 'signed out can vote? no');
  assert.equal(canVoteWith(user, false, null), false, 'votes not loaded must not look like "no vote"');
  assert.equal(canVoteWith(user, true, null), true, 'first vote is always allowed');
  const recent = { distro: 'Ubuntu', date: new Date(Date.now() - 30 * 864e5).toISOString() };
  assert.equal(canVoteWith(user, true, recent), false, 'vote 30 days ago must still be locked');
  const old = { distro: 'Ubuntu', date: new Date(Date.now() - 200 * 864e5).toISOString() };
  assert.equal(canVoteWith(user, true, old), true, 'vote 200 days ago must be unlocked');
});

// generateExplanation builds the "Why this distro" HTML from the current answers.
const explanationSrc = sliceBetween('function generateExplanation', 'function matchesImmutablePreference');

test('generateExplanation: non-empty reason list for full answers and partial share-link answers', () => {
  const makeGen = (answers) => new Function('answers', dataSrc + '\n' + explanationSrc + '\n' + scoringSrc + '\nreturn generateExplanation;')(answers);
  for (const set of FULL_ANSWER_SETS) {
    const { calculateRecommendation } = loadLogic({ ...set });
    const pick = calculateRecommendation();
    const out = makeGen({ ...set })(pick);
    assert.ok(typeof out === 'string' && out.includes('<p'), `empty explanation for ${JSON.stringify(set)}`);
    assert.ok(out.includes(pick.name), 'explanation should name the distro');
  }
  // Partial answers (share link with only some questions answered) must not throw.
  const { distros } = loadLogic({ ...BASELINE });
  assert.ok(makeGen({ 1: 'beginner' })(distros[0]).includes('<p'));
  // No answers at all (distro-only share link): say the result came from the link.
  const shared = makeGen({})(distros[0]);
  assert.ok(shared.includes('Shared result'));
  assert.ok(!shared.includes('scored highest'));
});

test('generateExplanation: a lost base preference is not described as impossible when that base is still eligible', () => {
  const answers = { 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '4gb', 5: 'no', 6: 'fedora', 7: 'kde', 8: 'rolling', 9: 'creative' };
  const { calculateRecommendation } = loadLogic(answers);
  const pick = calculateRecommendation();
  const out = new Function('answers', dataSrc + '\n' + explanationSrc + '\n' + scoringSrc + '\nreturn generateExplanation;')(answers)(pick);
  assert.equal(pick.base === 'fedora', false, `expected a non-Fedora pick, got ${pick.name}`);
  assert.match(out, /scored better overall/);
  assert.doesNotMatch(out, /No Fedora-based distro matched/);
});

test('generateExplanation: an unsuitable requested-base distro is not described as still fitting', () => {
  const answers = { 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '4gb', 5: 'yes', 6: 'independent', 7: 'gnome', 8: 'rolling', 9: 'daily' };
  const { calculateRecommendation } = loadLogic(answers);
  const pick = calculateRecommendation();
  const out = new Function('answers', dataSrc + '\n' + explanationSrc + '\n' + scoringSrc + '\nreturn generateExplanation;')(answers)(pick);
  assert.equal(pick.base === 'independent', false, `expected a non-independent pick, got ${pick.name}`);
  assert.match(out, /No independent-based distro matched/);
  assert.doesNotMatch(out, /A independent-based/);
  assert.doesNotMatch(out, /still fits? your other answers/);
});

test('generateExplanation: Arch and independent base notes use "An"', () => {
  const makeGen = (answers) => new Function('answers', dataSrc + '\n' + explanationSrc + '\n' + scoringSrc + '\nreturn generateExplanation;')(answers);
  const archAnswers = { 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '4gb', 5: 'no', 6: 'arch', 7: 'gnome', 8: 'stable', 9: 'daily' };
  const independentAnswers = { 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '8gb', 5: 'no', 6: 'independent', 7: 'gnome', 8: 'stable', 9: 'daily' };
  const archPick = loadLogic(archAnswers).calculateRecommendation();
  const independentPick = loadLogic(independentAnswers).calculateRecommendation();
  assert.notEqual(archPick.base, 'arch');
  assert.notEqual(independentPick.base, 'independent');
  const archOut = makeGen(archAnswers)(archPick);
  const independentOut = makeGen(independentAnswers)(independentPick);
  assert.match(archOut, /An Arch-based distro still fits/);
  assert.doesNotMatch(archOut, /A Arch-based/);
  assert.match(independentOut, /An independent-based distro still fits/);
  assert.doesNotMatch(independentOut, /A independent-based/);
});

test('restoreLeaderboardFocus keeps the same Vote button without scrolling', () => {
  const src = sliceBetween('function restoreLeaderboardFocus', '// Navigation');
  const focused = [];
  const voidBtn = {
    getAttribute: (name) => name === 'aria-label' ? 'Vote for Void Linux' : null,
    focus: (opts) => focused.push({ id: 'void', opts })
  };
  const status = { focus: (opts) => focused.push({ id: 'status', opts }) };
  const document = {
    contains: () => false,
    querySelectorAll: () => [voidBtn],
    querySelector: (sel) => sel.includes('tabindex') ? status : voidBtn
  };
  const restore = new Function('document', src + '\nreturn restoreLeaderboardFocus;')(document);
  restore(voidBtn, true, 'Vote for Void Linux');
  assert.deepEqual(focused, [{ id: 'void', opts: { preventScroll: true } }]);
});

test('the whole inline script parses (the marker slices alone would miss a syntax error elsewhere)', () => {
  assert.doesNotThrow(() => new Function(js));
});

// Shared validation rules used by sign-up, login and the profile editor.
const validationSrc = sliceBetween('const USERNAME_PATTERN', 'function escapeLike');
const { USERNAME_PATTERN, MIN_PASSWORD_LENGTH } = new Function(validationSrc + '\nreturn { USERNAME_PATTERN, MIN_PASSWORD_LENGTH };')();

test('USERNAME_PATTERN matches the documented rule 3-20 letters/digits/underscore', () => {
  assert.equal(String(USERNAME_PATTERN), '/^[a-zA-Z0-9_]{3,20}$/');
  for (const ok of ['abc', 'Alice_01', 'a'.repeat(20)]) assert.ok(USERNAME_PATTERN.test(ok), ok);
  for (const bad of ['', 'ab', 'a'.repeat(21), 'has space', 'dash-name', 'ümlaut', 'a\nb', '<script>']) assert.ok(!USERNAME_PATTERN.test(bad), JSON.stringify(bad));
  assert.equal(MIN_PASSWORD_LENGTH, 8);
});

// voteTooSoonDate parses the unlock date out of the server's VOTE_TOO_SOON message.
const voteTooSoonDate = new Function(
  sliceBetween('function voteTooSoonDate', 'function renderLeaderboard') + '\nreturn voteTooSoonDate;'
)();

test('voteTooSoonDate extracts the date from VOTE_TOO_SOON, null for anything else', () => {
  assert.equal(voteTooSoonDate('VOTE_TOO_SOON: you can change your vote again on 2027-03-01'), '2027-03-01');
  assert.equal(voteTooSoonDate('some other error'), null);
  assert.equal(voteTooSoonDate(''), null);
  assert.equal(voteTooSoonDate(null), null);
  assert.equal(voteTooSoonDate('again on not-a-date'), null);
});

// normalizeAvatarUrl: lowercase the https:// scheme, reject other schemes.
const normalizeAvatarUrl = new Function(
  sliceBetween('function normalizeAvatarUrl', 'async function saveProfile') + '\nreturn normalizeAvatarUrl;'
)();

test('normalizeAvatarUrl normalizes scheme case and rejects non-https', () => {
  assert.equal(normalizeAvatarUrl('HTTPS://example.com/a.png'), 'https://example.com/a.png');
  assert.equal(normalizeAvatarUrl('https://example.com/a.png'), 'https://example.com/a.png');
  assert.equal(normalizeAvatarUrl('http://example.com/a.png'), null);
  assert.equal(normalizeAvatarUrl('javascript:alert(1)'), null);
  assert.equal(normalizeAvatarUrl(''), '');
  assert.equal(normalizeAvatarUrl(undefined), '');
});

// needsNvidiaWarning: pure form of the warning condition in showResults.
const needsNvidiaWarning = new Function(
  sliceBetween('function needsNvidiaWarning', 'function showResults') + '\nreturn needsNvidiaWarning;'
)();

test('needsNvidiaWarning fires only for nvidia answers on unsupported/manual distros', () => {
  const { distros } = loadLogic({ ...BASELINE });
  const nvidiaAuto = distros.find(d => d.nvidiaEase === 'auto');
  const nvidiaManual = distros.find(d => d.nvidiaEase === 'manual');
  const noNvidia = distros.find(d => !d.gpuSupport.includes('nvidia'));
  assert.equal(needsNvidiaWarning('nvidia', nvidiaAuto), false);
  assert.equal(needsNvidiaWarning('nvidia', nvidiaManual), true);
  assert.equal(needsNvidiaWarning('nvidia', noNvidia), true);
  assert.equal(needsNvidiaWarning('amd', noNvidia), false);
  assert.equal(needsNvidiaWarning(undefined, noNvidia), false, 'missing answer (share link) must not warn');
});

const voteStateSrc = sliceBetween('function applyVotesSnapshot', '// Initialize');
const { applyVotesSnapshot, applyLocalVote, leaderboardMedal } = new Function(
  voteStateSrc + '\nreturn { applyVotesSnapshot, applyLocalVote, leaderboardMedal };'
)();

test('applyVotesSnapshot counts one current vote per user, newest row wins', () => {
  // User a's newest row is first, so a later older row must not replace it.
  const rows = [
    { user_id: 'a', distro: 'Debian', voted_at: '2026-06-01T00:00:00Z' },
    { user_id: 'a', distro: 'Ubuntu', voted_at: '2026-01-01T00:00:00Z' },
    { user_id: 'a', distro: 'Arch Linux', voted_at: 'not-a-date' },
    { user_id: 'b', distro: 'Fedora Workstation', voted_at: '2025-01-01T00:00:00Z' },
    { user_id: 'b', distro: 'Debian', voted_at: '2026-03-01T00:00:00Z' },
    { user_id: 'c', distro: '', voted_at: '2026-01-01T00:00:00Z' }
  ];
  const { votes, lastVote } = applyVotesSnapshot(rows, 'a');
  assert.deepEqual(votes, { Debian: 2 });
  assert.deepEqual(lastVote, { distro: 'Debian', date: '2026-06-01T00:00:00Z' });
  assert.equal(applyVotesSnapshot(rows, 'nobody').lastVote, null);
});

test('applyLocalVote moves a saved vote when the reload did not come back', () => {
  const first = applyLocalVote({ votes: { Ubuntu: 2 }, lastVote: { distro: 'Ubuntu', date: '2026-01-01T00:00:00Z' } }, 'Debian', '2026-08-01T00:00:00Z');
  assert.deepEqual(first.votes, { Ubuntu: 1, Debian: 1 });
  assert.deepEqual(first.lastVote, { distro: 'Debian', date: '2026-08-01T00:00:00Z' });
  const again = applyLocalVote(first, 'Debian', '2027-02-01T00:00:00Z');
  assert.deepEqual(again.votes, { Ubuntu: 1, Debian: 1 });
  assert.equal(again.lastVote.date, '2027-02-01T00:00:00Z');
});

const commentDraftToRestore = new Function(
  sliceBetween('function commentDraftToRestore', 'async function submitComment') + '\nreturn commentDraftToRestore;'
)();

test('comment draft is restored only when that refresh rendered', () => {
  assert.equal(commentDraftToRestore(true, 'still typing'), 'still typing');
  assert.equal(commentDraftToRestore(false, 'still typing'), '');
  assert.equal(commentDraftToRestore(true, ''), '');
});

test('leaderboardMedal skips distros with no votes', () => {
  assert.equal(leaderboardMedal(0, 0), '');
  assert.equal(leaderboardMedal(2, 0), '');
  assert.equal(leaderboardMedal(0, 4), '🥇');
  assert.equal(leaderboardMedal(1, 1), '🥈');
  assert.equal(leaderboardMedal(2, 1), '🥉');
  assert.equal(leaderboardMedal(3, 9), '');
});

test('dialog tooltip and comment text stay usable', () => {
  const tooltip = html.slice(html.indexOf('.tooltip {'), html.indexOf('.tooltip h4'));
  const modal = html.slice(html.indexOf('.modal {'), html.indexOf('.modal.active'));
  const comment = html.slice(html.indexOf('.comment-text {'), html.indexOf('.comment-form'));
  assert.match(tooltip, /z-index:\s*3000/);
  assert.match(modal, /z-index:\s*2000/);
  assert.ok(Number(tooltip.match(/z-index:\s*(\d+)/)[1]) > Number(modal.match(/z-index:\s*(\d+)/)[1]));
  assert.match(comment, /white-space:\s*pre-wrap/);
  assert.match(comment, /overflow-wrap:\s*anywhere/, 'a long pasted link must wrap, not widen the dialog');
  assert.match(html, /align-items:\s*safe center/);
  const focus = sliceBetween('function showModalEl', 'function hideModalEl');
  assert.equal(focus.includes('a[href]'), false);
  assert.equal(focus.includes('#distroModalTitle'), true);
  assert.match(sliceBetween('function setBackgroundInert', 'function showModalEl'), /el\.id !== 'tooltip'/);
});

test('mobile/a11y guards: grids clamp to 100%, wiki terms show focus, skip link clears the sticky nav, copy fallback focuses', () => {
  // Narrow phones must not clip grid cards (body{overflow-x:hidden} cuts overflow off):
  // .distro-grid and .result-details already use min(...,100%); .alt-grid and the distro
  // dialog's detail grid must too.
  const altGrid = html.slice(html.indexOf('.alt-grid {'), html.indexOf('.alt-card {'));
  assert.match(altGrid, /minmax\(min\(250px, 100%\), 1fr\)/, '.alt-grid must clamp its track to the container');
  assert.match(html, /minmax\(min\(150px, 100%\), 1fr\)/, 'distro dialog detail grid must clamp its track');
  // Keyboard focus on wiki terms (quiz questions, bootloader text) needs a visible outline.
  const focusRule = html.slice(html.indexOf('.option:focus-visible'), html.indexOf('.option-label {'));
  assert.match(focusRule, /\.wiki-term:focus-visible/, '.wiki-term missing from the :focus-visible outline rule');
  assert.match(focusRule, /outline:\s*2px solid/);
  // The skip link must land clear of the sticky nav (~80px), not underneath it.
  const container = html.slice(html.indexOf('.container {'), html.indexOf('/* Sections */'));
  assert.match(container, /scroll-margin-top:\s*\d+px/, '.container needs scroll-margin-top for the skip link');
  // The execCommand copy fallback must focus the temp textarea before selecting:
  // iOS only copies a selection in the focused element.
  const uiSrc = sliceBetween('// Share & compare UI', '// Explore');
  const fb = uiSrc.slice(uiSrc.indexOf('function fallbackCopyText'));
  assert.ok(fb.indexOf('ta.focus()') !== -1 && fb.indexOf('ta.focus()') < fb.indexOf('ta.select()'),
    'fallbackCopyText must focus the textarea before select()');
  assert.match(fb, /ta\.setSelectionRange\(0, ta\.value\.length\)/);
  // The temp textarea is removed right after the copy; focus must go back to the
  // element that had it (the Share button), not drop to <body>.
  assert.match(fb, /const prevFocus = document\.activeElement/);
  // Check presence first: indexOf returns -1 for a missing call, which would
  // wrongly satisfy the ordering assertion below.
  assert.ok(fb.indexOf('ta.remove()') !== -1, 'fallbackCopyText must remove the temp textarea');
  assert.ok(fb.indexOf('ta.remove()') < fb.indexOf('prevFocus.focus()'),
    'focus must be restored after ta.remove()');
});

test('phone layout and accessibility guards: inline-block .btn, flex-wrap result actions, Q6 tooltip, nav aria-current, and non-nested compare checkboxes', () => {
  // .btn is used on <a> tags (Visit Website / Visit Official Website); without inline-block
  // vertical padding overlaps wrapped buttons and margin-bottom is ignored.
  const btnRule = html.slice(html.indexOf('.btn {'), html.indexOf('.btn-primary {'));
  assert.match(btnRule, /display:\s*inline-block/);
  assert.match(btnRule, /text-decoration:\s*none/);

  // Result action row must wrap cleanly with gap instead of margin-left: 1rem indenting wrapped rows.
  const showResultsSrc = sliceBetween('function showResults', 'function generateExplanation');
  assert.match(showResultsSrc, /display:\s*flex;\s*flex-wrap:\s*wrap;\s*gap:\s*1rem/);
  assert.ok(!showResultsSrc.includes('id="shareBtn" onclick="shareResult(this)" style="margin-left: 1rem;"'),
    'wrapped result buttons must use flex gap instead of margin-left');

  // File input in profile modal must allow shrinking inside its flex container on narrow phones.
  const avatarInputTag = html.match(/<input id="profileAvatarFile"[^>]*>/)?.[0] || '';
  assert.match(avatarInputTag, /min-width:\s*0/);
  assert.match(avatarInputTag, /max-width:\s*100%/);

  // Q6 "base distribution" tooltip must point to the baseDistribution wiki entry.
  const { wikiTerms, quizQuestions } = new Function(dataSrc + '\nreturn { wikiTerms, quizQuestions };')();
  const q6 = quizQuestions.find(q => q.id === 6);
  const termMatch = q6.question.match(/data-term="([^"]+)"/);
  assert.ok(termMatch, 'Q6 should have a wiki-term tooltip');
  assert.equal(termMatch[1], 'baseDistribution', 'Q6 "base distribution" must open baseDistribution tooltip');
  assert.ok(wikiTerms.baseDistribution, 'wikiTerms missing entry for baseDistribution');

  // Alternative cards must keep the compare checkbox outside .alt-card-body (not nested inside
  // role="button"), keep the full card clickable via ::after overlay, and give every checkbox a
  // distro-specific aria-label in rendered output.
  assert.ok(!/<div class="alt-card"[^>]*role="button"/.test(showResultsSrc),
    '.alt-card must not put role="button" around the compare checkbox');
  const altCardCss = html.slice(html.indexOf('.alt-card {'), html.indexOf('.alt-card:hover {'));
  assert.match(altCardCss, /position:\s*relative/);
  assert.match(altCardCss, /\.alt-card-body::after[\s\S]*inset:\s*0/);
  assert.match(altCardCss, /\.alt-card \.compare-toggle[\s\S]*z-index:\s*1/);
  const focusRule = html.slice(html.indexOf('.option:focus-visible'), html.indexOf('.option-label {'));
  assert.match(focusRule, /\.alt-card-body:focus-visible/);

  const els = { quizContent: {}, progressFill: { style: {} }, progressBar: { setAttribute() {} }, quizAnnouncer: {} };
  const renderedApi = new Function('answers', 'document',
    'let sharedResultName = null, lastResultName;\n' + dataSrc +
    sliceBetween('function needsNvidiaWarning', 'function restartQuiz') +
    sliceBetween('function capitalizeFirst', '// Form errors') +
    '\nconst pick = calculateRecommendation(); const alts = calculateAlternatives(pick); showResults(); return { pick, alts };'
  )({ ...BASELINE }, { getElementById: id => els[id] });
  const rendered = els.quizContent.innerHTML;
  assert.ok(rendered.includes(`aria-label="Compare this distro: ${escapeHtml(renderedApi.pick.name)}"`),
    'main checkbox missing voice-matched distro aria-label');
  const cards = rendered.split('<div class="alt-card"').slice(1);
  assert.equal(cards.length, renderedApi.alts.length);
  cards.forEach((card, i) => {
    const bodyStart = card.indexOf('class="alt-card-body" role="button" tabindex="0"');
    assert.ok(bodyStart !== -1, `alt card ${i} missing .alt-card-body button`);
    // Count nested <div> tags inside .alt-card-body to find its exact closing </div>.
    let depth = 0;
    let bodyClose = -1;
    const tagRe = /<\/?div\b[^>]*>/g;
    tagRe.lastIndex = card.lastIndexOf('<div', bodyStart);
    let m;
    while ((m = tagRe.exec(card)) !== null) {
      if (m[0].startsWith('</')) depth--;
      else depth++;
      if (depth === 0) {
        bodyClose = m.index + m[0].length;
        break;
      }
    }
    assert.ok(bodyClose !== -1, `alt card ${i} .alt-card-body closing div not found`);
    const checkboxIdx = card.indexOf('class="compare-checkbox"');
    assert.ok(checkboxIdx > bodyClose, `alt card ${i} compare checkbox must sit outside .alt-card-body`);
    assert.ok(card.slice(bodyClose).includes(`aria-label="Compare ${escapeHtml(renderedApi.alts[i].name)}"`),
      `alt card ${i} compare checkbox missing distro aria-label`);
  });

  // Active nav button exposes aria-current="page" initially and via activateSection().
  assert.match(html, /<button class="nav-btn active" data-section="quiz" aria-current="page">/);
  const activateSrc = sliceBetween('function activateSection', 'function shareResult');
  const makeNavEl = (section, active) => {
    const classes = new Set(active ? ['active'] : []);
    const attrs = active ? { 'aria-current': 'page' } : {};
    return {
      dataset: { section },
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
      setAttribute: (k, v) => { attrs[k] = v; },
      removeAttribute: (k) => { delete attrs[k]; },
      getAttribute: (k) => attrs[k] ?? null
    };
  };
  const navBtns = ['quiz', 'explore', 'wiki', 'install', 'leaderboard'].map(s => makeNavEl(s, s === 'quiz'));
  const sections = Object.fromEntries(['quiz', 'explore', 'wiki', 'install', 'leaderboard'].map(s => [s, makeNavEl(s, s === 'quiz')]));
  const navDoc = {
    getElementById: id => sections[id],
    querySelectorAll: sel => sel === '.nav-btn' ? navBtns : sel === '.section' ? Object.values(sections) : [],
    querySelector: sel => {
      const m = sel.match(/^\.nav-btn\[data-section="(.+)"\]$/);
      return m ? navBtns.find(b => b.dataset.section === m[1]) || null : null;
    }
  };
  const activateSection = new Function('document', 'window', activateSrc + '\nreturn activateSection;')(navDoc, { scrollTo() {} });
  activateSection('explore');
  for (const b of navBtns) {
    assert.equal(b.getAttribute('aria-current'), b.dataset.section === 'explore' ? 'page' : null, b.dataset.section);
  }
  activateSection('wiki');
  for (const b of navBtns) {
    assert.equal(b.getAttribute('aria-current'), b.dataset.section === 'wiki' ? 'page' : null, b.dataset.section);
  }
});

test('a rate-limited login says to wait instead of calling the password wrong', async () => {
  const src = sliceBetween('async function handleLogin', 'function renderAuth');
  const errors = [];
  const document = {
    getElementById: (id) => id === 'authUsername' ? { value: 'alice' } : { value: 'correct-horse' }
  };
  const supabaseClient = {
    from: () => ({
      select: () => ({
        ilike: () => ({
          maybeSingle: async () => ({ data: { id: 'u1' }, error: null })
        })
      })
    }),
    auth: {
      signInWithPassword: async () => ({ data: null, error: { status: 429, message: 'Request rate limit reached' } })
    }
  };
  const handleLogin = new Function(
    'document', 'USERNAME_PATTERN', 'announceAuthError', 'supabaseClient', 'escapeLike', 'loginEmailFor',
    'loadProfile', 'closeAuthModal', 'renderAuth', 'loadVotes', 'renderLeaderboard',
    src + '\nreturn handleLogin;'
  )(document, /^[a-zA-Z0-9_]{3,20}$/, (m) => errors.push(m), supabaseClient, (s) => s, (id) => id + '@distropicker.local',
    async () => {}, () => {}, () => {}, async () => {}, () => {});
  await handleLogin();
  assert.deepEqual(errors, ['Too many attempts. Wait a moment and try again.']);
});
