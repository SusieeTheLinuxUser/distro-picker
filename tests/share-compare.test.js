'use strict';

// Tests for the share-link (#r=<slug>&a=<compact answers>) and compare helpers
// in index.html. Run with: node --test tests/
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

function sliceBetween(fromMarker, toMarker) {
  const from = js.indexOf(fromMarker);
  const to = js.indexOf(toMarker);
  if (from === -1) throw new Error(`marker not found in last <script> of index.html: ${JSON.stringify(fromMarker)}`);
  if (to === -1 || to < from) throw new Error(`marker not found (or out of order) after ${JSON.stringify(fromMarker)}: ${JSON.stringify(toMarker)}`);
  return js.slice(from, to);
}

const dataSrc = sliceBetween('const wikiTerms', '// Supabase'); // wikiTerms, quizQuestions, distros
const shareSrc = sliceBetween('// Share links & compare', '// Share & compare UI'); // pure share/compare helpers
const uiSrc = sliceBetween('// Share & compare UI', '// Explore'); // DOM wiring: applyShareHash, activateSection, shareResult, ...
const capitalizeFirstSrc = sliceBetween('function capitalizeFirst', 'function escapeHtml');

function loadShare() {
  return new Function(
    'answers',
    dataSrc + '\n' + shareSrc + '\n' + capitalizeFirstSrc +
      '\nreturn { distros, quizQuestions, distroSlug, distroFromSlug, encodeAnswers, decodeAnswers, buildShareHash, parseShareHash, shareUrlBase, compareFields, compareRows };'
  )({});
}

// Load the DOM-wiring section with stubbed window/document and the outer state as
// closure vars, so applyShareHash()'s assignments to answers/sharedResultName/currentQuestion
// are observable.
function loadShareUI(initialState, hash) {
  const el = () => {
    const classes = new Set();
    return { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) }, classes, dataset: {} };
  };
  const byId = {};
  const navBtns = ['quiz', 'explore', 'wiki', 'install', 'leaderboard'].map(s => { const b = el(); b.dataset.section = s; return b; });
  const sections = ['quiz', 'explore', 'wiki', 'install', 'leaderboard'].map(s => { const e = el(); byId[s] = e; return e; });
  const documentStub = {
    getElementById: id => (byId[id] = byId[id] || el()),
    querySelectorAll: sel => (sel === '.nav-btn' ? navBtns : sel === '.section' ? sections : []),
    querySelector: sel => {
      const m = sel.match(/^\.nav-btn\[data-section="(.+)"\]$/);
      return m ? navBtns.find(b => b.dataset.section === m[1]) || null : null;
    }
  };
  const windowStub = { location: { hash }, scrollTo: () => {} };
  const factory = new Function(
    'window', 'document', 'navigator',
    'var answers = ' + JSON.stringify(initialState.answers) + ';\n' +
    'var sharedResultName = ' + JSON.stringify(initialState.sharedResultName) + ';\n' +
    'var currentQuestion = ' + JSON.stringify(initialState.currentQuestion) + ';\n' +
    'var lastResultName = ' + JSON.stringify(initialState.lastResultName) + ';\n' +
    dataSrc + '\n' + shareSrc + '\n' + uiSrc + '\n' + capitalizeFirstSrc + '\n' +
    'return { applyShareHash, get answers() { return answers; }, get sharedResultName() { return sharedResultName; }, get currentQuestion() { return currentQuestion; } };'
  );
  const api = factory(windowStub, documentStub, {});
  return { api, byId, navBtns, sections };
}

const BASELINE = { 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '16gb', 5: 'no', 6: 'any', 7: 'any', 8: 'any', 9: 'gaming' };

const FULL_ANSWER_SETS = [
  { ...BASELINE },
  { 1: 'advanced', 2: 'desktop', 3: 'amd', 4: '8gb', 5: 'yes', 6: 'arch', 7: 'kde', 8: 'rolling', 9: 'development' },
  { 1: 'intermediate', 2: 'both', 3: 'intel', 4: '4gb', 5: 'yes', 6: 'independent', 7: 'minimal', 8: 'semi', 9: 'creative' },
  { 1: 'some', 2: 'laptop', 3: 'none', 4: '16gb', 5: 'no', 6: 'fedora', 7: 'gnome', 8: 'stable', 9: 'daily' }
];

test('distroSlug: punctuation and case collapse to a safe slug, slugs are unique across distros', () => {
  const { distros, distroSlug } = loadShare();
  assert.equal(distroSlug('Pop!_OS'), 'pop-os');
  assert.equal(distroSlug('Fedora Silverblue'), 'fedora-silverblue');
  assert.equal(distroSlug('KDE neon'), 'kde-neon');
  assert.equal(distroSlug('openSUSE Tumbleweed'), 'opensuse-tumbleweed');
  const slugs = distros.map(d => distroSlug(d.name));
  for (const s of slugs) assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/, `unsafe slug ${s}`);
  assert.equal(new Set(slugs).size, slugs.length, 'duplicate slugs: ' + slugs.join(','));
});

test('distroFromSlug: whitelist lookup, rejects anything that is not exactly one known slug', () => {
  const { distroFromSlug } = loadShare();
  assert.equal(distroFromSlug('ubuntu')?.name, 'Ubuntu');
  assert.equal(distroFromSlug('pop-os')?.name, 'Pop!_OS');
  for (const bad of ['', 'UBUNTU', 'Ubuntu', 'ubuntu ', ' ubuntu', 'ubun-tu<script>', '<script>alert(1)</script>', '../ubuntu', 'ubuntu&x=1', 'a'.repeat(200), null, undefined, 42]) {
    assert.equal(distroFromSlug(bad), null, `accepted bad slug ${JSON.stringify(bad)}`);
  }
});

test('encode/decode answers round-trip for full answer sets', () => {
  const { quizQuestions, encodeAnswers, decodeAnswers } = loadShare();
  for (const set of FULL_ANSWER_SETS) {
    const compact = encodeAnswers(set);
    assert.equal(compact.length, quizQuestions.length, 'one char per question');
    assert.match(compact, /^[0-9a-z-]+$/, 'compact uses only base-36 digits and dash');
    assert.deepEqual(decodeAnswers(compact), set, `round trip failed for ${JSON.stringify(set)}`);
  }
});

test('encode/decode handles partial answers with - for unanswered questions', () => {
  const { encodeAnswers, decodeAnswers } = loadShare();
  assert.deepEqual(decodeAnswers(encodeAnswers({ 1: 'beginner' })), { 1: 'beginner' });
  assert.deepEqual(decodeAnswers(encodeAnswers({})), {});
  assert.deepEqual(decodeAnswers(encodeAnswers({ 9: 'server' })), { 9: 'server' });
});

test('decodeAnswers rejects invalid input instead of guessing', () => {
  const { quizQuestions, decodeAnswers } = loadShare();
  const n = quizQuestions.length;
  for (const bad of ['', 'a', 'x'.repeat(n + 1), '!' + '-'.repeat(n - 1), 'A' + '-'.repeat(n - 1), 'z' + '-'.repeat(n - 1), ' '.repeat(n), null, undefined, 9]) {
    assert.equal(decodeAnswers(bad), null, `accepted invalid compact ${JSON.stringify(bad)}`);
  }
  // An index char beyond the option count of that question is invalid (max 5 options -> 0-4).
  assert.equal(decodeAnswers('5' + '-'.repeat(n - 1)), null);
  // '0' is the first option of every question, so all-zeros is valid.
  assert.notEqual(decodeAnswers('0'.repeat(n)), null);
});

test('decoded answers only ever contain whitelisted option values (fuzz)', () => {
  const { quizQuestions, decodeAnswers } = loadShare();
  const n = quizQuestions.length;
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$%^&*()_+= <>?/-';
  let seed = 12345;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 500; i++) {
    let s = '';
    for (let j = 0; j < n; j++) s += chars[Math.floor(rand() * chars.length)];
    const decoded = decodeAnswers(s);
    if (decoded === null) continue;
    for (const [qid, value] of Object.entries(decoded)) {
      const q = quizQuestions.find(q => String(q.id) === qid);
      assert.ok(q && q.options.some(o => o.value === value), `non-whitelisted value ${value} for q${qid} from ${JSON.stringify(s)}`);
    }
  }
});

test('buildShareHash/parseShareHash round-trip: #r=<slug>&a=<compact>', () => {
  const { buildShareHash, parseShareHash } = loadShare();
  for (const set of FULL_ANSWER_SETS) {
    const hash = buildShareHash(set, 'Ubuntu');
    assert.match(hash, /^#r=ubuntu&a=[0-9a-z-]+$/, `unexpected hash ${hash}`);
    const parsed = parseShareHash(hash);
    assert.equal(parsed.distroName, 'Ubuntu');
    assert.deepEqual(parsed.answers, set);
  }
});

test('buildShareHash omits a when nothing is answered; hash without answers falls back to the distro', () => {
  const { buildShareHash, parseShareHash } = loadShare();
  assert.equal(buildShareHash({}, 'Ubuntu'), '#r=ubuntu');
  const parsed = parseShareHash('#r=ubuntu');
  assert.equal(parsed.distroName, 'Ubuntu');
  assert.equal(parsed.answers, null);
});

test('parseShareHash: invalid answers fall back to the distro, invalid distro needs valid answers, junk returns null', () => {
  const { encodeAnswers, parseShareHash } = loadShare();
  const compact = encodeAnswers(BASELINE);

  const both = parseShareHash(`#r=fedora-silverblue&a=${compact}`);
  assert.equal(both.distroName, 'Fedora Silverblue');
  assert.deepEqual(both.answers, BASELINE);

  // Answers valid, distro slug unknown -> still usable (answers win).
  const answersOnly = parseShareHash(`#r=not-a-distro&a=${compact}`);
  assert.equal(answersOnly.distroName, null);
  assert.deepEqual(answersOnly.answers, BASELINE);

  // Distro valid, answers invalid -> distro only.
  const distroOnly = parseShareHash('#r=arch-linux&a=zzzzzzzzz');
  assert.equal(distroOnly.distroName, 'Arch Linux');
  assert.equal(distroOnly.answers, null);

  // Neither usable -> null (page just starts the quiz).
  for (const junk of ['', '#', '#r=', '#a=', '#r=<script>alert(1)</script>&a=!!!!!!!!', '#foo=bar', '#r=ubuntu%00', 'r=ubuntu&a=0--------']) {
    assert.equal(parseShareHash(junk), null, `accepted junk hash ${JSON.stringify(junk)}`);
  }

  // Extra params are ignored.
  const extra = parseShareHash(`#utm_source=x&r=ubuntu&a=${compact}`);
  assert.equal(extra.distroName, 'Ubuntu');
  assert.deepEqual(extra.answers, BASELINE);
});

test('share hash never carries raw HTML: parse output contains only known names/values', () => {
  const { distros, quizQuestions, parseShareHash, encodeAnswers } = loadShare();
  const evil = '#r=' + encodeURIComponent('<img src=x onerror=alert(1)>') + '&a=' + encodeURIComponent('"><script>alert(1)</script>');
  assert.equal(parseShareHash(evil), null);
  const names = new Set(distros.map(d => d.name));
  const allValues = new Set(quizQuestions.flatMap(q => q.options.map(o => o.value)));
  const parsed = parseShareHash('#r=ubuntu&a=' + encodeAnswers(BASELINE));
  assert.ok(names.has(parsed.distroName));
  for (const v of Object.values(parsed.answers)) assert.ok(allValues.has(v));
});

test('compareFields cover exactly the requested fields and exist on every distro', () => {
  const { distros, compareFields } = loadShare();
  assert.deepEqual(compareFields.map(f => f.key), ['base', 'release', 'desktop', 'difficulty', 'bootloader', 'gpuSupport', 'ramRecommended']);
  assert.deepEqual(compareFields.map(f => f.label), ['Base', 'Release', 'Desktop', 'Difficulty', 'Bootloader', 'GPU support', 'RAM recommended']);
  for (const d of distros) {
    for (const f of compareFields) {
      assert.ok(d[f.key] !== undefined && d[f.key] !== null, `${d.name} missing ${f.key}`);
      assert.equal(typeof f.format(d[f.key]), 'string', `format(${f.key}) of ${d.name} is not a string`);
    }
  }
});

test('shareUrlBase: http(s) pages keep their origin, file: and other pages use the public site', () => {
  const { shareUrlBase } = loadShare();
  assert.equal(shareUrlBase('https:', 'https://distropicker.com', '/'), 'https://distropicker.com/');
  assert.equal(shareUrlBase('http:', 'http://localhost:8000', '/index.html'), 'http://localhost:8000/index.html');
  assert.equal(shareUrlBase('file:', 'null', '/tmp/index.html'), 'https://distropicker.com/');
  assert.equal(shareUrlBase('about:', 'null', 'blank'), 'https://distropicker.com/');
  assert.equal(shareUrlBase(undefined, 'null', '/x'), 'https://distropicker.com/');
});

test('applyShareHash: valid answers are applied and recompute the result; pinned distro clears old answers', () => {
  const { encodeAnswers } = loadShare();
  const compact = encodeAnswers(BASELINE);

  // Answers present: they win, any pinned distro is dropped.
  const withAnswers = loadShareUI({ answers: {}, sharedResultName: 'Ubuntu', currentQuestion: 0, lastResultName: null }, `#r=ubuntu&a=${compact}`);
  assert.equal(withAnswers.api.applyShareHash(), true);
  assert.deepEqual(withAnswers.api.answers, BASELINE);
  assert.equal(withAnswers.api.sharedResultName, null);
  assert.equal(withAnswers.api.currentQuestion, 9);

  // Distro-only hash after a completed quiz: previous answers must be cleared so a
  // re-copied share link cannot override the pinned distro with stale answers.
  const distroOnly = loadShareUI({ answers: { ...BASELINE }, sharedResultName: null, currentQuestion: 9, lastResultName: 'Pop!_OS' }, '#r=ubuntu');
  assert.equal(distroOnly.api.applyShareHash(), true);
  assert.deepEqual(distroOnly.api.answers, {}, 'stale answers kept after distro-only hash');
  assert.equal(distroOnly.api.sharedResultName, 'Ubuntu');
  assert.equal(distroOnly.api.currentQuestion, 9);

  // Invalid hash: no-op, state untouched.
  const invalid = loadShareUI({ answers: { ...BASELINE }, sharedResultName: null, currentQuestion: 3, lastResultName: null }, '#r=<script>&a=zzzz');
  assert.equal(invalid.api.applyShareHash(), false);
  assert.deepEqual(invalid.api.answers, BASELINE);
  assert.equal(invalid.api.sharedResultName, null);
  assert.equal(invalid.api.currentQuestion, 3);
});

test('applyShareHash: accepted hash activates the Quiz section and its nav button', () => {
  const { encodeAnswers } = loadShare();
  const { api, byId, navBtns } = loadShareUI({ answers: {}, sharedResultName: null, currentQuestion: 0, lastResultName: null }, `#r=ubuntu&a=${encodeAnswers(BASELINE)}`);
  // Simulate the visitor being on Explore.
  byId.explore.classList.add('active');
  navBtns.find(b => b.dataset.section === 'explore').classList.add('active');
  assert.equal(api.applyShareHash(), true);
  assert.equal(byId.quiz.classList.contains('active'), true, 'quiz section not activated');
  assert.equal(byId.explore.classList.contains('active'), false, 'explore section still active');
  assert.equal(navBtns.find(b => b.dataset.section === 'quiz').classList.contains('active'), true, 'quiz nav button not activated');
  assert.equal(navBtns.find(b => b.dataset.section === 'explore').classList.contains('active'), false, 'explore nav button still active');
});

test('showResults only offers comparison when at least two distros match', () => {
  const render = new Function('answers', 'document',
    'let sharedResultName = null, lastResultName;\n' + dataSrc +
    sliceBetween('function needsNvidiaWarning', 'function restartQuiz') +
    sliceBetween('function capitalizeFirst', '// Form errors') +
    '\nshowResults();'
  );
  const server = { ...BASELINE, 3: 'nvidia', 9: 'server' };
  for (const [immutable, expected] of [['no', 0], ['yes', 0], ['unsure', 0]]) {
    // Beginner laptop server answers leave only Debian (traditional) or NixOS (immutable).
    // Chimera and the other server distros are advanced or not laptop-friendly, so they
    // are not offered as alternatives and Compare stays hidden.
    const els = { quizContent: {}, progressFill: { style: {} }, progressBar: { setAttribute() {} }, quizAnnouncer: {} };
    render({ ...server, 5: immutable }, { getElementById: id => els[id] });
    const result = els.quizContent.innerHTML;
    assert.equal((result.match(/class="compare-checkbox"/g) || []).length, expected, immutable);
    assert.equal(result.includes('class="compare-bar"'), expected > 0, immutable);
    assert.ok(result.includes('id="shareBtn"'));
  }
});

test('onCompareToggle/updateCompareButton: the 2-3 selection gate', () => {
  const checkboxes = [
    { checked: true, value: 'Ubuntu' },
    { checked: true, value: 'Debian' },
    { checked: false, value: 'Arch Linux' },
    { checked: false, value: 'NixOS' }
  ];
  const els = {};
  const documentStub = {
    getElementById: id => (els[id] = els[id] || { textContent: '', disabled: false }),
    querySelectorAll: sel => (sel === '.compare-checkbox:checked' ? checkboxes.filter(c => c.checked) : []),
    querySelector: () => null
  };
  const windowStub = { location: { hash: '' }, scrollTo: () => {} };
  const factory = new Function(
    'window', 'document', 'navigator',
    'var answers = {};\nvar sharedResultName = null;\nvar currentQuestion = 0;\nvar lastResultName = null;\n' +
    dataSrc + '\n' + shareSrc + '\n' + uiSrc + '\n' + capitalizeFirstSrc + '\n' +
    'return { onCompareToggle, updateCompareButton };'
  );
  const { onCompareToggle, updateCompareButton } = factory(windowStub, documentStub, {});

  // 2 selected -> enabled, label says 2
  updateCompareButton();
  assert.equal(els.compareBtn.disabled, false);
  assert.match(els.compareBtn.textContent, /Compare 2/);
  assert.match(els.compareHint.textContent, /ready to compare/);

  // a 3rd is accepted
  checkboxes[2].checked = true;
  onCompareToggle(checkboxes[2]);
  assert.equal(checkboxes[2].checked, true);
  assert.equal(els.compareBtn.disabled, false);

  // a 4th is rejected again and announced
  checkboxes[3].checked = true;
  onCompareToggle(checkboxes[3]);
  assert.equal(checkboxes[3].checked, false, 'the 4th checkbox must be unchecked again');
  assert.match(els.quizAnnouncer.textContent, /at most 3/);

  // fewer than 2 -> disabled
  checkboxes[1].checked = false;
  checkboxes[2].checked = false;
  updateCompareButton();
  assert.equal(els.compareBtn.disabled, true);
  assert.equal(els.compareBtn.textContent, 'Compare Selected');
  assert.match(els.compareHint.textContent, /Tick 2.3 distros/);
});

test('compareRows: one row per field, one value per known distro, unknown names dropped', () => {
  const { compareRows } = loadShare();
  const rows = compareRows(['Ubuntu', 'Linux Mint', 'Arch Linux']);
  assert.equal(rows.length, 7);
  const byLabel = Object.fromEntries(rows.map(r => [r.label, r.values]));
  assert.deepEqual(byLabel['Base'], ['Debian', 'Debian', 'Arch']);
  assert.deepEqual(byLabel['Release'], ['Stable', 'Stable', 'Rolling']);
  assert.deepEqual(byLabel['GPU support'], ['NVIDIA, AMD, Intel', 'NVIDIA, AMD, Intel', 'NVIDIA, AMD, Intel']);
  assert.deepEqual(byLabel['RAM recommended'], ['8GB', '4GB', '4GB']);
  assert.equal(byLabel['Bootloader'].every(v => typeof v === 'string' && v.length > 0), true);

  const withUnknown = compareRows(['Ubuntu', 'Not A Real Distro']);
  assert.ok(withUnknown.every(r => r.values.length === 1));
  assert.deepEqual(compareRows([]), compareRows([]).map(r => ({ label: r.label, values: [] })));
  assert.ok(compareRows(null).every(r => r.values.length === 0));
});

test('compareRows shows distro facts even when the quiz uses broader categories', () => {
  const { compareRows } = loadShare();
  const rows = compareRows(['Regata OS', 'Pop!_OS', 'Fedora Workstation', 'Fedora Silverblue', 'Fedora Kinoite']);
  const values = label => rows.find(row => row.label === label).values;
  assert.equal(values('Base')[0], 'openSUSE');
  assert.equal(values('Bootloader')[1], 'systemd-boot (UEFI) or GRUB (BIOS)');
  assert.deepEqual(values('Release').slice(2), Array(3).fill('About every 6 months'));
});
