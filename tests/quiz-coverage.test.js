'use strict';

// Quiz coverage and tie-break tests for the inline scoring code in index.html
// (audit M4/M5/L1/L2/L3/L4/L6 helpers). Run with: node --test tests/
// Node built-ins only. No npm, no dependencies.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const INDEX_HTML = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(INDEX_HTML, 'utf8');

const scriptBlocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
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
const utilSrc = sliceBetween('function capitalizeFirst', '// Form errors'); // capitalizeFirst, gpuLabels/gpuLabel, luminance/contrast, textColorOn, darkenForWhiteText, initialAvatarSvg, escapeHtml

// One shared mutable `answers` object so the 216k-combo sweep stays fast.
const answers = {};
const logic = new Function(
  'answers',
  dataSrc + '\n' + scoringSrc + '\nreturn { distros, quizQuestions, calculateRecommendation, calculateAlternatives };'
)(answers);
const { distros, quizQuestions, calculateRecommendation } = logic;
// gpuLabels lives with the data (before the parse-time startup render), the rest of the
// helpers after capitalizeFirst — combine both slices for the utils factory.
const utils = new Function('answers', dataSrc + '\n' + utilSrc + '\nreturn { capitalizeFirst, gpuLabel, relativeLuminance, contrastRatio, textColorOn, darkenForWhiteText, initialAvatarSvg };')({});

function setAnswers(obj) {
  for (const k of Object.keys(answers)) delete answers[k];
  Object.assign(answers, obj);
}

test('data: every distro has a unique popularity rank and a known nvidiaEase', () => {
  const ranks = distros.map(d => d.popularity);
  for (const d of distros) {
    assert.ok(Number.isInteger(d.popularity), `popularity missing on ${d.name}`);
    if (d.gpuSupport.includes('nvidia')) {
      assert.ok(d.nvidiaEase === 'auto' || d.nvidiaEase === 'manual' || d.nvidiaEase === undefined,
        `unexpected nvidiaEase on ${d.name}`);
    }
  }
  assert.equal(new Set(ranks).size, ranks.length, 'duplicate popularity ranks: ' + ranks.join(','));
  // audit L4 data, checked against each project's docs in the 2026-12-22 fact check
  assert.equal(distros.find(d => d.name === 'Arch Linux').nvidiaEase, 'manual');
  assert.equal(distros.find(d => d.name === 'Garuda Linux').nvidiaEase, undefined, 'Garuda offers the driver itself');
  for (const n of ['Bazzite', 'Nobara', 'Pop!_OS', 'CachyOS', 'Tuxedo OS', 'Omarchy']) {
    assert.equal(distros.find(d => d.name === n).nvidiaEase, 'auto', `${n} should be auto`);
  }
  assert.equal(distros.find(d => d.name === 'Bazzite').needsOver4gb, true, 'Bazzite needs 8GB to install');
  assert.equal(distros.find(d => d.name === 'Qubes OS').needsOver4gb, true, 'Qubes requires at least 8GB');
  assert.equal(distros.find(d => d.name === 'Chimera Linux').musl, true, 'Chimera is musl-only');
  assert.equal(distros.filter(d => d.musl).map(d => d.name).join(), 'Chimera Linux');
});

test('audit M5: the mainstream beginner answer set picks Ubuntu, not the last array entry', () => {
  // Used to tie Ubuntu/Pop!_OS/Zorin/Tuxedo at 255 and award Tuxedo OS by array position.
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'amd', 4: '8gb', 5: 'unsure', 6: 'debian', 7: 'any', 8: 'stable', 9: 'daily' });
  const pick = calculateRecommendation();
  assert.equal(pick.name, 'Ubuntu');
});

test('audit M5: tie-break is deterministic and independent of array order', () => {
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'amd', 4: '8gb', 5: 'unsure', 6: 'debian', 7: 'any', 8: 'stable', 9: 'daily' });
  const first = calculateRecommendation().name;
  // Re-running with the same answers must give the same pick.
  assert.equal(calculateRecommendation().name, first);
  // A full tie (same score, same detail) falls back to popularity then name, so
  // reversing the distros array must not change the winner.
  const reversed = new Function(
    'answers',
    dataSrc + '\ndistros.reverse();\n' + scoringSrc + '\nreturn { calculateRecommendation };'
  )(answers);
  assert.equal(reversed.calculateRecommendation().name, first);
});

test('audit M4: elementary OS can win (GNOME answers match its Pantheon desktop)', () => {
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '4gb', 5: 'no', 6: 'debian', 7: 'gnome', 8: 'stable', 9: 'daily' });
  assert.equal(calculateRecommendation().name, 'elementary OS');
});

test('all 216,000 answer sets: every distro can win and all suggestions fit graphics and Ubuntu RAM requirements', () => {
  const wins = new Set();
  let combos = 0;
  (function rec(qi) {
    if (qi === quizQuestions.length) {
      combos++;
      const pick = calculateRecommendation();
      wins.add(pick.name);
      for (const d of [pick, ...logic.calculateAlternatives(pick)]) {
        if (answers[4] === '4gb') {
          assert.notEqual(d.name, 'Ubuntu', 'Ubuntu Desktop requires 6GB: ' + JSON.stringify(answers));
        }
        if (answers[3] !== 'none') {
          assert.ok(d.gpuSupport.includes(answers[3]), `${d.name} lacks GPU support for ${JSON.stringify(answers)}`);
        }
        if (answers[9] === 'gaming' || answers[9] === 'creative') {
          assert.notEqual(d.name, 'Qubes OS', `Qubes uses software rendering for apps: ${JSON.stringify(answers)}`);
          assert.notEqual(d.name, 'Chimera Linux', `Chimera is musl-only and a poor fit for ${answers[9]}: ${JSON.stringify(answers)}`);
        }
      }
      return;
    }
    const q = quizQuestions[qi];
    for (const opt of q.options) {
      answers[q.id] = opt.value;
      rec(qi + 1);
    }
    delete answers[q.id];
  })(0);
  assert.equal(combos, 216000, `expected 216000 combinations, got ${combos}`);
  const never = distros.filter(d => !wins.has(d.name)).map(d => d.name);
  assert.deepEqual(never, [], `distros that can never win: ${never.join(', ')}`);
});

test('audit L1: missing share-link answers count as no preference, not as real answers', () => {
  // Only question 1 answered (like #a=0--------): desktop/release must not award
  // their 'any'-field bonuses, so the pick equals the explicit no-preference answers.
  setAnswers({ 1: 'beginner' });
  const partial = calculateRecommendation().name;
  setAnswers({ 1: 'beginner', 7: 'any', 8: 'any' });
  assert.equal(calculateRecommendation().name, partial);
  setAnswers({ 1: 'beginner', 6: 'any', 7: 'any', 8: 'any' });
  const baseAny = calculateRecommendation().name;
  setAnswers({ 1: 'beginner' });
  assert.equal(calculateRecommendation().name, baseAny);
});

test('audit L2: an advanced distro is heavily penalized for beginners', () => {
  // beginner / server-ish answers: NixOS must not be the pick just for release breadth
  setAnswers({ 1: 'beginner', 2: 'desktop', 3: 'none', 4: '8gb', 5: 'no', 6: 'any', 7: 'any', 8: 'any', 9: 'server' });
  const pick = calculateRecommendation();
  assert.notEqual(pick.difficulty, 'advanced', `beginner got advanced pick ${pick.name}`);
});

test('quality pass 2026-12: a beginner on an NVIDIA laptop never gets a hard or manual-NVIDIA distro', () => {
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '8gb', 5: 'unsure', 6: 'any', 7: 'any', 8: 'any', 9: 'daily' });
  const pick = calculateRecommendation();
  assert.notEqual(pick.difficulty, 'advanced', `beginner got advanced pick ${pick.name}`);
  assert.notEqual(pick.nvidiaEase, 'manual', `beginner got manual-NVIDIA pick ${pick.name}`);
  assert.ok(pick.gpuSupport.includes('nvidia'), `${pick.name} lacks NVIDIA support`);
  assert.ok(pick.laptopFriendly, `${pick.name} is not laptop-friendly`);
});

test('quality pass 2026-12: beginner + Arch base + NVIDIA + gaming must not pick manual-NVIDIA Arch', () => {
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '4gb', 5: 'no', 6: 'arch', 7: 'kde', 8: 'rolling', 9: 'gaming' });
  const pick = calculateRecommendation();
  assert.notEqual(pick.nvidiaEase, 'manual', `beginner got manual-NVIDIA pick ${pick.name}`);
  assert.notEqual(pick.difficulty, 'advanced', `beginner got advanced pick ${pick.name}`);
});

test('quality pass 2026-12: a 4GB laptop user never gets a 16GB-recommended or non-laptop-friendly distro', () => {
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '4gb', 5: 'no', 6: 'fedora', 7: 'kde', 8: 'rolling', 9: 'creative' });
  const pick = calculateRecommendation();
  assert.notEqual(pick.ramRecommended, '16gb', `4GB user got 16GB-recommended ${pick.name}`);
  assert.ok(pick.laptopFriendly, `laptop user got non-laptop-friendly ${pick.name}`);
});

test('quality pass 2026-12: beginner picking independent + development must not get Qubes OS', () => {
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'intel', 4: '16gb', 5: 'no', 6: 'independent', 7: 'xfce', 8: 'stable', 9: 'development' });
  const pick = calculateRecommendation();
  assert.notEqual(pick.difficulty, 'advanced', `beginner got advanced pick ${pick.name}`);
});

test('quality pass 2026-12: beginner wanting an immutable distro gets the least-hard immutable option, not Bazzite/NixOS', () => {
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'nvidia', 4: '8gb', 5: 'yes', 6: 'any', 7: 'any', 8: 'any', 9: 'daily' });
  const pick = calculateRecommendation();
  assert.ok(pick.immutable, `pick ${pick.name} is not immutable`);
  assert.notEqual(pick.difficulty, 'advanced', `beginner got advanced pick ${pick.name}`);
});

test('gaming + immutable prefers Bazzite when it can install and no other base was named', () => {
  setAnswers({ 1: 'some', 2: 'desktop', 3: 'amd', 4: '16gb', 5: 'yes', 6: 'any', 7: 'any', 8: 'any', 9: 'gaming' });
  const pick = calculateRecommendation();
  assert.equal(pick.name, 'Bazzite');
});

test('some experience does not get advanced wrong-base, 16GB Qubes on 8GB, or non-gaming NixOS over fitting distros', () => {
  setAnswers({ 1: 'some', 2: 'desktop', 3: 'amd', 4: '4gb', 5: 'no', 6: 'fedora', 7: 'kde', 8: 'rolling', 9: 'development' });
  assert.equal(calculateRecommendation().base, 'fedora');

  setAnswers({ 1: 'some', 2: 'laptop', 3: 'intel', 4: '8gb', 5: 'no', 6: 'independent', 7: 'xfce', 8: 'stable', 9: 'development' });
  assert.notEqual(calculateRecommendation().name, 'Qubes OS');

  setAnswers({ 1: 'some', 2: 'desktop', 3: 'nvidia', 4: '8gb', 5: 'unsure', 6: 'independent', 7: 'gnome', 8: 'stable', 9: 'gaming' });
  assert.notEqual(calculateRecommendation().difficulty, 'advanced');

  setAnswers({ 1: 'some', 2: 'desktop', 3: 'nvidia', 4: '8gb', 5: 'unsure', 6: 'independent', 7: 'kde', 8: 'stable', 9: 'gaming' });
  assert.equal(calculateRecommendation().name, 'Regata OS');
});

test('beginner laptop alternatives stay beginner-safe and laptop-friendly', () => {
  setAnswers({ 1: 'beginner', 2: 'laptop', 3: 'intel', 4: '8gb', 5: 'no', 6: 'arch', 7: 'any', 8: 'any', 9: 'daily' });
  const pick = calculateRecommendation();
  for (const alt of logic.calculateAlternatives(pick)) {
    assert.notEqual(alt.difficulty, 'advanced', alt.name);
    assert.ok(alt.laptopFriendly, alt.name);
  }
});

test('quality pass 2026-12 sweep: no clearly bad pick in any of the 216,000 answer sets (non-server)', () => {
  // Invariants for non-server use: beginners never get advanced distros, NVIDIA users
  // never get unsupported GPUs or manual-setup distros at low experience, 4GB users
  // never get 16GB distros or see one whose installer needs more than 4GB, laptop users
  // never get non-laptop-friendly distros.
  (function rec(qi) {
    if (qi === quizQuestions.length) {
      if (answers[9] === 'server') return;
      const pick = calculateRecommendation();
      if (answers[1] === 'beginner') {
        // Skip combos where the immutable/server filters leave only advanced distros
        // (e.g. immutable + independent base): the hard preferences force the pick.
        const eligible = distros.filter(d => {
          if (answers[5] === 'yes' && !d.immutable) return false;
          if (answers[5] === 'no' && d.immutable) return false;
          return true;
        });
        if (eligible.some(d => d.difficulty !== 'advanced')) {
          assert.notEqual(pick.difficulty, 'advanced',
            `beginner got advanced pick ${pick.name} for ${JSON.stringify(answers)}`);
        }
      }
      if (answers[3] === 'nvidia') {
        assert.ok(pick.gpuSupport.includes('nvidia'),
          `NVIDIA user got ${pick.name} without NVIDIA support for ${JSON.stringify(answers)}`);
        if (answers[1] === 'beginner' || answers[1] === 'some') {
          assert.notEqual(pick.nvidiaEase, 'manual',
            `low-experience NVIDIA user got manual-setup ${pick.name} for ${JSON.stringify(answers)}`);
        }
      }
      if (answers[4] === '4gb') {
        assert.notEqual(pick.ramRecommended, '16gb',
          `4GB user got 16GB-recommended ${pick.name} for ${JSON.stringify(answers)}`);
        assert.ok(![pick, ...logic.calculateAlternatives(pick)].some(d => d.needsOver4gb),
          `4GB user is offered a distro that needs more RAM for ${JSON.stringify(answers)}`);
      }
      if (answers[2] === 'laptop') {
        assert.ok(pick.laptopFriendly,
          `laptop user got non-laptop-friendly ${pick.name} for ${JSON.stringify(answers)}`);
      }
      if (answers[1] === 'some' && answers[6] !== 'any' && pick.difficulty === 'advanced') {
        assert.equal(pick.base, answers[6],
          `some-experience user got wrong-base advanced ${pick.name} for ${JSON.stringify(answers)}`);
      }
      for (const alt of logic.calculateAlternatives(pick)) {
        if (answers[1] === 'beginner') {
          assert.notEqual(alt.difficulty, 'advanced',
            `beginner alternative ${alt.name} is advanced for ${JSON.stringify(answers)}`);
        }
        if (answers[2] === 'laptop') {
          assert.ok(alt.laptopFriendly,
            `laptop alternative ${alt.name} is not laptop-friendly for ${JSON.stringify(answers)}`);
        }
      }
      return;
    }
    const q = quizQuestions[qi];
    for (const opt of q.options) {
      answers[q.id] = opt.value;
      rec(qi + 1);
    }
    delete answers[q.id];
  })(0);
});

test('gpuLabels is declared before the parse-time startup render (regression, PR #39 review)', () => {
  // On a fresh load with a share hash, the init block calls renderQuestion() -> showResults()
  // -> gpuLabel() while the script is still evaluating, so the const must already be initialized.
  const initIdx = js.indexOf('// Initialize');
  const labelsIdx = js.indexOf('const gpuLabels');
  assert.ok(labelsIdx !== -1, 'const gpuLabels not found');
  assert.ok(initIdx !== -1, '// Initialize marker not found');
  assert.ok(labelsIdx < initIdx, 'gpuLabels must be declared before the startup render block');
});

test('audit L3: gpuLabel renders vendor names correctly', () => {
  assert.equal(utils.gpuLabel('nvidia'), 'NVIDIA');
  assert.equal(utils.gpuLabel('amd'), 'AMD');
  assert.equal(utils.gpuLabel('intel'), 'Intel');
  assert.equal(utils.gpuLabel('something'), 'Something');
});

test('audit M6: the Visit Website button keeps >= 4.5:1 contrast on every distro brand color', () => {
  for (const d of distros) {
    const text = utils.textColorOn(d.brandColor);
    assert.ok(['#0a0e27', '#ffffff'].includes(text), `unexpected text color for ${d.name}`);
    // Mid-tone brand colors (e.g. NixOS) get a slightly darkened button background.
    const bg = text === '#ffffff' ? utils.darkenForWhiteText(d.brandColor) : d.brandColor;
    const ratio = utils.contrastRatio(bg, text);
    assert.ok(ratio >= 4.5,
      `${d.name} brand ${d.brandColor} with ${text} on ${bg} is below 4.5:1 (${ratio.toFixed(2)})`);
  }
  // The audit's failing cases must now get white text (they failed with dark text).
  for (const name of ['MX Linux', 'Chimera Linux', 'Bazzite', 'Debian', 'Tuxedo OS', 'Garuda Linux', 'Void Linux', 'Qubes OS', 'NixOS']) {
    const d = distros.find(x => x.name === name);
    assert.equal(utils.textColorOn(d.brandColor), '#ffffff', `${name} should get white text`);
  }
  // Light brand colors keep the dark site text.
  assert.equal(utils.textColorOn('#00ff88'), '#0a0e27');
  assert.equal(utils.textColorOn('#87cf3e'), '#0a0e27');
});

test('contrast helpers: known WCAG values', () => {
  assert.ok(Math.abs(utils.contrastRatio('#000000', '#ffffff') - 21) < 0.01);
  assert.ok(Math.abs(utils.contrastRatio('#777777', '#777777') - 1) < 0.01);
  assert.ok(Math.abs(utils.relativeLuminance('#ffffff') - 1) < 0.001);
  assert.ok(Math.abs(utils.relativeLuminance('#000000')) < 0.001);
});

test('audit L15: initialAvatarSvg is an inline SVG data URI with the escaped initial', () => {
  const uri = utils.initialAvatarSvg('alice');
  assert.ok(uri.startsWith('data:image/svg+xml;utf8,'), 'not an inline SVG data URI');
  const svg = decodeURIComponent(uri.slice('data:image/svg+xml;utf8,'.length));
  assert.ok(svg.includes('>A</text>'), 'initial letter missing');
  assert.ok(!svg.includes('ui-avatars.com'), 'must not call the third-party avatar service');
  const evil = utils.initialAvatarSvg('<script>');
  const evilSvg = decodeURIComponent(evil.slice('data:image/svg+xml;utf8,'.length));
  assert.ok(!evilSvg.includes('<script>'), 'initial must be escaped');
});
