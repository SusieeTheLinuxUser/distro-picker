'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Written before running the quiz. Each row has a person, answers in question
// order, reasonable picks and examples of bad fits. The shortlist is about
// suitability. Hard requirements still apply (e.g. only two of the three
// server distros are traditional).
// Experience, device, GPU, RAM, immutable, base, desktop, release, use.
const people = [
  ['First Linux install on an old laptop', 'beginner laptop intel 4gb unsure any xfce stable daily',
    ['Linux Mint', 'MX Linux', 'Debian'], ['Arch Linux', 'Bazzite', 'Omarchy']],
  ['Parent replacing Windows for email', 'beginner desktop none 8gb no debian any stable daily',
    ['Linux Mint', 'Ubuntu', 'Zorin OS', 'elementary OS', 'Pop!_OS'], ['NixOS', 'Arch Linux']],
  ['First-time NVIDIA gamer', 'beginner desktop nvidia 16gb unsure any any any gaming',
    ['Pop!_OS', 'Nobara', 'Bazzite', 'Zorin OS', 'Regata OS'], ['Void Linux', 'Arch Linux', 'Qubes OS']],
  ['AMD gamer who likes rolling KDE', 'intermediate desktop amd 16gb no arch kde rolling gaming',
    ['CachyOS', 'Garuda Linux', 'Manjaro', 'EndeavourOS'], ['Omarchy', 'Qubes OS']],
  ['Living room gaming PC with rollbacks', 'some desktop amd 16gb yes fedora kde any gaming',
    ['Bazzite', 'Fedora Kinoite', 'Fedora Silverblue'], ['Nobara', 'Garuda Linux']],
  ['Web developer on a Fedora laptop', 'intermediate laptop intel 16gb no fedora gnome semi development',
    ['Fedora Workstation', 'Ubuntu', 'Debian', 'openSUSE Tumbleweed'], ['Omarchy', 'Qubes OS']],
  ['Developer who wants atomic GNOME', 'intermediate laptop amd 16gb yes fedora gnome semi development',
    ['Fedora Silverblue', 'Vanilla OS', 'Fedora Kinoite'], ['Fedora Workstation', 'Arch Linux']],
  ['Student who hates constant updates', 'some laptop intel 8gb no debian any stable daily',
    ['Linux Mint', 'Ubuntu', 'Debian', 'Pop!_OS', 'Zorin OS'], ['Arch Linux', 'Garuda Linux', 'Omarchy']],
  // No privacy question. This person wants a modest, controllable daily system.
  ['Privacy fan on a refurbished notebook', 'intermediate laptop intel 4gb no debian xfce stable daily',
    ['Debian', 'MX Linux', 'Linux Mint'], ['Qubes OS', 'Bazzite']],
  ['Tiling fan with a GeForce desktop', 'advanced desktop nvidia 16gb no arch minimal rolling daily',
    ['Omarchy', 'Arch Linux', 'CachyOS', 'EndeavourOS'], ['Qubes OS', 'elementary OS']],
  ['Terminal-first Arch developer', 'advanced desktop amd 8gb no arch minimal rolling development',
    ['Arch Linux', 'Omarchy', 'EndeavourOS', 'Void Linux'], ['Qubes OS', 'Zorin OS']],
  ['GNOME developer on rolling Arch', 'intermediate desktop amd 16gb no arch gnome rolling development',
    ['EndeavourOS', 'CachyOS', 'Manjaro', 'openSUSE Tumbleweed'], ['Omarchy', 'Qubes OS']],
  ['Home file server on a spare PC', 'some desktop none 4gb no any any stable server',
    ['Debian', 'Chimera Linux', 'NixOS'], ['Linux Mint', 'Ubuntu', 'Bazzite']],
  ['Experienced admin with a rolling server', 'advanced desktop none 8gb no independent minimal rolling server',
    ['Chimera Linux', 'Debian', 'NixOS'], ['Omarchy', 'Void Linux']],
  ['Admin open to a declarative home server', 'advanced desktop none 16gb unsure independent any stable server',
    ['NixOS', 'Debian', 'Chimera Linux'], ['Fedora Silverblue', 'Omarchy']],
  ['Video editor with NVIDIA', 'some desktop nvidia 16gb no any kde any creative',
    ['Nobara', 'Tuxedo OS', 'Pop!_OS', 'CachyOS', 'Regata OS'], ['Qubes OS', 'Chimera Linux']],
  ['New Linux artist on an AMD workstation', 'beginner desktop amd 16gb no any any any creative',
    ['Nobara', 'Ubuntu', 'Linux Mint', 'Pop!_OS', 'Zorin OS'], ['NixOS', 'Omarchy']],
  ['KDE fan wanting a Debian base', 'some desktop intel 8gb no debian kde semi daily',
    ['KDE neon', 'Tuxedo OS', 'Debian'], ['Omarchy', 'Void Linux']],
  ['KDE user wanting atomic updates', 'intermediate desktop amd 8gb yes fedora kde semi daily',
    ['Fedora Kinoite', 'Bazzite', 'Fedora Silverblue'], ['KDE neon', 'Tuxedo OS']],
  ['Newcomer wanting immutable GNOME', 'beginner laptop intel 8gb yes debian gnome any daily',
    ['Vanilla OS', 'Fedora Silverblue', 'Fedora Kinoite'], ['Ubuntu', 'NixOS']],
  ['Student learning programming on 4 GB', 'beginner laptop intel 4gb no any any stable development',
    ['Linux Mint', 'MX Linux', 'Debian', 'Ubuntu', 'elementary OS'], ['Qubes OS', 'Nobara', 'Omarchy']],
  ['Plasma user with two rolling PCs', 'intermediate both amd 16gb no independent kde rolling daily',
    ['openSUSE Tumbleweed', 'Solus', 'CachyOS', 'Manjaro', 'Garuda Linux'], ['Omarchy', 'Qubes OS']],
  ['Minimalist building a lean workstation', 'advanced desktop intel 4gb no independent minimal rolling development',
    ['Void Linux', 'Chimera Linux', 'Arch Linux', 'Debian'], ['Qubes OS', 'Nobara']],
  ['NVIDIA laptop for stable development', 'some laptop nvidia 16gb no debian any stable development',
    ['Pop!_OS', 'Ubuntu', 'Debian', 'Linux Mint', 'Tuxedo OS'], ['Omarchy', 'Chimera Linux']],
  ['First-time user drawn to Arch tiling', 'beginner desktop amd 8gb no arch minimal rolling daily',
    ['Manjaro', 'CachyOS', 'EndeavourOS', 'Garuda Linux', 'Linux Mint'], ['Omarchy', 'Arch Linux', 'Void Linux']],
];

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const data = js.slice(js.indexOf('const wikiTerms'), js.indexOf('// Supabase'));
const scoring = js.slice(js.indexOf('function matchesImmutablePreference'), js.indexOf('function restartQuiz'));
const load = new Function('answers', data + scoring + '\nreturn { quizQuestions, distros, calculateRecommendation };');

for (const [person, choices, acceptable, bad] of people) {
  test(person, () => {
    const answers = {};
    const { quizQuestions, distros, calculateRecommendation } = load(answers);
    const values = choices.split(' ');
    assert.equal(values.length, quizQuestions.length);
    quizQuestions.forEach(({ id, options }, i) => {
      assert.ok(options.some(o => o.value === values[i]), `Invalid answer ${values[i]} for question ${id}`);
      answers[id] = values[i];
    });
    for (const name of [...acceptable, ...bad]) {
      assert.ok(distros.some(d => d.name === name), `Unknown distro: ${name}`);
    }
    const { name, immutable } = calculateRecommendation();
    if (answers[5] !== 'unsure') assert.equal(immutable, answers[5] === 'yes', name);
    assert.ok(!bad.includes(name), `Bad fit: ${name}`);
    assert.ok(acceptable.includes(name), `Got ${name}, expected one of ${acceptable.join(', ')}`);
  });
}
