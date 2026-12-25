'use strict';

// Tests for the Omarchy entry (added 2026-12-25): every field the quiz and the dialogs
// read, its share link, and the picks it may and may not win (checked over all 216,000
// answer sets). Run with: node --test tests/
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
const scoringSrc = sliceBetween('function matchesImmutablePreference', 'function restartQuiz'); // matches*, calculateRecommendation, calculateAlternatives
const shareSrc = sliceBetween('// Share links & compare', '// Share & compare UI'); // pure share/compare helpers
const uiSrc = sliceBetween('// Share & compare UI', '// Explore'); // applyShareHash, ...
const capitalizeFirstSrc = sliceBetween('function capitalizeFirst', 'function escapeHtml');

// Build the sliced code around its own `answers` object.
function load(answers) {
  return new Function(
    'answers',
    dataSrc + '\n' + scoringSrc + '\n' + shareSrc + '\n' + capitalizeFirstSrc +
      '\nreturn { distros, quizQuestions, calculateRecommendation, calculateAlternatives, matchesDesktopPreference, compareFields, distroSlug, distroFromSlug, buildShareHash, parseShareHash, encodeAnswers };'
  )(answers);
}

const omarchyIn = (api) => api.distros.find(d => d.name === 'Omarchy');

// An experienced user who asks for exactly what Omarchy is: Arch, a tiling window
// manager, rolling releases.
const TILING_ARCH = { 1: 'advanced', 2: 'desktop', 3: 'nvidia', 4: '16gb', 5: 'no', 6: 'arch', 7: 'minimal', 8: 'rolling', 9: 'development' };

test('Omarchy: every field the quiz, the result card, the distro dialog and the compare table read is filled', () => {
  const api = load({});
  const omarchy = omarchyIn(api);
  assert.ok(omarchy, 'Omarchy is missing from distros');

  // calculateRecommendation() reads these
  assert.equal(omarchy.base, 'arch');
  assert.equal(omarchy.immutable, false);
  assert.equal(omarchy.release, 'rolling');
  assert.equal(omarchy.desktop, 'minimal'); // the "Minimal/WM" option: Hyprland is a tiling window manager
  assert.equal(omarchy.difficulty, 'advanced');
  assert.ok(Array.isArray(omarchy.useCase) && omarchy.useCase.length > 0, 'useCase is empty');
  assert.ok(Array.isArray(omarchy.gpuSupport) && omarchy.gpuSupport.length > 0, 'gpuSupport is empty');
  assert.equal(typeof omarchy.laptopFriendly, 'boolean');
  assert.equal(typeof omarchy.ramRecommended, 'string');
  assert.ok(Number.isInteger(omarchy.popularity), 'popularity missing');
  if (omarchy.gpuSupport.includes('nvidia')) {
    assert.ok(['auto', 'manual', undefined].includes(omarchy.nvidiaEase), `unexpected nvidiaEase ${omarchy.nvidiaEase}`);
  }

  // showResults(), renderDistroModal() and compareRows() print these
  for (const key of ['name', 'description', 'tags', 'website', 'bootloader', 'brandColor']) {
    assert.ok(omarchy[key] !== undefined && omarchy[key] !== null && omarchy[key] !== '', `${key} missing on Omarchy`);
  }
  assert.ok(omarchy.tags.length > 0 && omarchy.tags.every(t => typeof t === 'string' && t.length > 0), 'tags');
  assert.match(omarchy.website, /^https:\/\/omarchy\.org\/$/, 'website should be the official site');
  assert.match(omarchy.bootloader, /systemd-boot/);
  assert.match(omarchy.bootloader, /Limine/);
  for (const f of api.compareFields) {
    assert.equal(typeof f.format(omarchy[f.key]), 'string', `compare field ${f.key} does not format`);
  }
});

test('Omarchy: checked values (2026-12-25 fact check, sources in the PR)', () => {
  const api = load({});
  const omarchy = omarchyIn(api);
  assert.deepEqual(omarchy.gpuSupport, ['nvidia', 'amd', 'intel']);
  assert.equal(omarchy.nvidiaEase, 'auto', 'the installer picks and installs the NVIDIA driver itself');
  assert.equal(omarchy.laptopFriendly, true);
  assert.equal(omarchy.ramRecommended, '8gb');
  assert.deepEqual(omarchy.useCase, ['daily', 'gaming', 'development']); // no 'server', no 'creative'
  assert.equal(omarchy.desktopStrict, true, 'ships Hyprland only, so it must not be offered for GNOME/KDE/XFCE');
  // Every older distro outranks Omarchy, so no tie between two older distros changes winner.
  const others = api.distros.filter(d => d.name !== 'Omarchy');
  assert.ok(others.length > 0 && others.every(d => d.popularity < omarchy.popularity), 'another distro ranks below Omarchy');
  // The alternatives take the first matching distros in array order: anywhere before Solus,
  // Omarchy pushes Solus out of "You might also like" for thousands of answer sets.
  const at = (name) => api.distros.findIndex(d => d.name === name);
  assert.ok(at('Omarchy') > at('Solus'), 'Omarchy must stay after Solus in distros');
});

test('Omarchy share link round-trips: #r=omarchy&a=<answers>, distro-only #r=omarchy, lookalikes rejected', () => {
  const api = load({});
  assert.equal(api.distroSlug('Omarchy'), 'omarchy');
  assert.equal(api.distroFromSlug('omarchy')?.name, 'Omarchy');
  for (const bad of ['Omarchy', 'omarchy-linux', 'omarchy ', ' omarchy', 'omarchy&x=1', null, undefined]) {
    assert.equal(api.distroFromSlug(bad), null, `accepted bad slug ${JSON.stringify(bad)}`);
  }

  const hash = api.buildShareHash(TILING_ARCH, 'Omarchy');
  assert.equal(hash, '#r=omarchy&a=' + api.encodeAnswers(TILING_ARCH));
  const parsed = api.parseShareHash(hash);
  assert.equal(parsed.distroName, 'Omarchy');
  assert.deepEqual(parsed.answers, TILING_ARCH);

  const distroOnly = api.parseShareHash(api.buildShareHash({}, 'Omarchy'));
  assert.equal(distroOnly.distroName, 'Omarchy');
  assert.equal(distroOnly.answers, null);

  // With valid answers the recomputed pick for this link is Omarchy itself, so what the
  // sharer saw is what the reader gets.
  const recomputed = load({ ...TILING_ARCH });
  assert.equal(recomputed.calculateRecommendation().name, 'Omarchy');
});

test('Omarchy: a distro-only share link pins the result to Omarchy (applyShareHash)', () => {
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
  const windowStub = { location: { hash: '#r=omarchy', scrollTo: () => {} }, scrollTo: () => {} };
  const factory = new Function(
    'window', 'document', 'navigator',
    'var answers = {};\nvar sharedResultName = null;\nvar currentQuestion = 0;\nvar lastResultName = null;\n' +
    dataSrc + '\n' + scoringSrc + '\n' + shareSrc + '\n' + uiSrc + '\n' + capitalizeFirstSrc +
    '\nreturn { applyShareHash, get sharedResultName() { return sharedResultName; }, get currentQuestion() { return currentQuestion; } };'
  );
  const api = factory(windowStub, documentStub, {});
  assert.equal(api.applyShareHash(), true);
  assert.equal(api.sharedResultName, 'Omarchy');
  assert.equal(api.currentQuestion, 9); // renderQuestion() then calls showResults()
});

test('Omarchy wins a sensible answer set (experienced user, Arch, Minimal/WM, rolling) with sensible alternatives', () => {
  const api = load({ ...TILING_ARCH });
  const pick = api.calculateRecommendation();
  assert.equal(pick.name, 'Omarchy', `got ${pick.name}`);
  const alts = api.calculateAlternatives(pick).map(d => d.name);
  assert.equal(alts.length, 3);
  assert.ok(!alts.includes('Omarchy'));
  // "You might also like": the other Arch-based distros, in array order.
  assert.deepEqual(alts, ['Manjaro', 'EndeavourOS', 'Arch Linux']);
});

test('Omarchy never wins, and is never offered as an alternative, for a beginner, a server, "immutable: yes" or another desktop (all 216,000 answer sets)', () => {
  const answers = {};
  const api = load(answers);
  const qs = api.quizQuestions;
  const forbidden = () => answers[1] === 'beginner' || answers[9] === 'server' || answers[5] === 'yes'
    || ['gnome', 'kde', 'xfce'].includes(answers[7]);
  let combos = 0;
  let wins = 0;
  let offered = 0;
  (function rec(qi) {
    if (qi === qs.length) {
      combos++;
      const pick = api.calculateRecommendation();
      if (pick.name === 'Omarchy') {
        wins++;
        assert.ok(!forbidden(), `Omarchy won for ${JSON.stringify(answers)}`);
      }
      if (api.calculateAlternatives(pick).some(d => d.name === 'Omarchy')) {
        offered++;
        assert.ok(!forbidden(), `Omarchy offered as an alternative for ${JSON.stringify(answers)}`);
      }
      return;
    }
    for (const opt of qs[qi].options) {
      answers[qs[qi].id] = opt.value;
      rec(qi + 1);
    }
    delete answers[qs[qi].id];
  })(0);
  assert.equal(combos, 216000, `expected 216000 combinations, got ${combos}`);
  assert.ok(wins > 0, 'Omarchy never wins');
  // Kept last in distros, Omarchy does not reach the alternatives at the moment; the guard
  // above stays for a future reorder.
  assert.equal(offered, 0, `Omarchy is listed as an alternative in ${offered} answer sets`);
});

test('desktopStrict: only Omarchy carries it; no preference and a missing answer (partial share link) keep it, GNOME/KDE/XFCE drop it', () => {
  const answers = {};
  const api = load(answers);
  assert.deepEqual(api.distros.filter(d => d.desktopStrict).map(d => d.name), ['Omarchy']);
  const omarchy = omarchyIn(api);
  for (const [wanted, expected] of [[undefined, true], ['any', true], ['minimal', true], ['gnome', false], ['kde', false], ['xfce', false]]) {
    if (wanted === undefined) delete answers[7]; else answers[7] = wanted;
    assert.equal(api.matchesDesktopPreference(omarchy), expected, `desktop answer ${wanted}`);
  }
  // Distros without the flag are unaffected, whatever the answer.
  for (const wanted of ['any', 'minimal', 'gnome', 'kde', 'xfce']) {
    answers[7] = wanted;
    for (const d of api.distros.filter(d => d.name !== 'Omarchy')) {
      assert.equal(api.matchesDesktopPreference(d), true, `${d.name} dropped for desktop answer ${wanted}`);
    }
  }
  // A GNOME answer on an otherwise Omarchy-shaped quiz no longer picks it and no longer lists it.
  answers[7] = 'gnome';
  const pick = api.calculateRecommendation();
  assert.notEqual(pick.name, 'Omarchy');
  assert.ok(!api.calculateAlternatives(pick).some(d => d.name === 'Omarchy'));
});
