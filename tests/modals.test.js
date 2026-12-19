'use strict';

// Modal close/focus behaviour from the inline script in index.html, run against tiny DOM fakes.
// Run with: node --test tests/
// Node built-ins only. No npm, no dependencies.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop()[1];

function sliceBetween(fromMarker, toMarker) {
  const from = js.indexOf(fromMarker);
  const to = toMarker ? js.indexOf(toMarker, from) : js.length;
  if (from === -1) throw new Error(`marker not found: ${JSON.stringify(fromMarker)}`);
  if (to === -1) throw new Error(`marker not found after ${JSON.stringify(fromMarker)}: ${JSON.stringify(toMarker)}`);
  return js.slice(from, to);
}

function fakeElement(id) {
  const handlers = {};
  return {
    id,
    handlers,
    addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
    fire(type, event) { for (const fn of handlers[type] || []) fn(event); }
  };
}

const CLOSERS = ['closeModal', 'closeAuthModal', 'closeProfileModal', 'closeCompareModal'];

test('a text selection dragged out of a dialog does not close it; a real backdrop click does', () => {
  const src = sliceBetween('// Close modal on click outside', '// Div buttons');
  const modals = {};
  const document = { getElementById: (id) => (modals[id] ||= fakeElement(id)) };
  const closed = [];
  const spies = CLOSERS.map(name => () => closed.push(name));
  new Function('document', ...CLOSERS, src)(document, ...spies);

  const distro = modals.distroModal;
  const textarea = { id: 'commentInput' };
  // Press inside the textarea, release on the backdrop: the browser clicks the backdrop.
  distro.fire('pointerdown', { target: textarea });
  distro.fire('click', { target: distro });
  assert.deepEqual(closed, [], 'drag-select out of the dialog closed it (typed comment lost)');

  distro.fire('pointerdown', { target: distro });
  distro.fire('click', { target: distro });
  assert.deepEqual(closed, ['closeModal']);

  modals.authModal.fire('pointerdown', { target: modals.authModal });
  modals.authModal.fire('click', { target: modals.authModal });
  assert.deepEqual(closed, ['closeModal', 'closeAuthModal']);
});

test('Escape during IME composition does not close the dialog', () => {
  const src = sliceBetween('// Close any open modal');
  const listeners = [];
  const document = {
    addEventListener: (type, fn) => listeners.push(fn),
    querySelectorAll: () => [{ id: 'distroModal' }]
  };
  const closed = [];
  const spies = CLOSERS.map(name => () => closed.push(name));
  new Function('document', 'wrapFocusIndex', ...CLOSERS, src)(document, () => -1, ...spies);

  for (const fn of listeners) fn({ key: 'Escape', isComposing: true });
  assert.deepEqual(closed, [], 'Escape that only cancels an IME composition closed the dialog');
  for (const fn of listeners) fn({ key: 'Escape', isComposing: false, keyCode: 229 }); // Safari
  assert.deepEqual(closed, [], 'Safari composition-cancel Escape (keyCode 229) closed the dialog');
  for (const fn of listeners) fn({ key: 'Escape', isComposing: false, keyCode: 27 });
  assert.deepEqual(closed, ['closeModal']);
});

test('the distro dialog opens focused on its title, not the comment box', () => {
  const src = sliceBetween('function showModalEl', 'function hideModalEl');
  let focused = null;
  const el = (name) => ({ focus: () => { focused = name; } });
  const nodes = {
    '#distroModalTitle': el('title'),
    'input:not([type="hidden"]), textarea, select': el('textarea'),
    '.modal-close': el('close')
  };
  const modal = {
    classList: { contains: () => false, add() {} },
    querySelector: (sel) => nodes[sel] || null
  };
  const document = { getElementById: () => modal, activeElement: null };
  const showModalEl = new Function('document', 'modalOpeners', 'setBackgroundInert', src + '\nreturn showModalEl;')(document, [], () => {});
  showModalEl('distroModal');
  assert.equal(focused, 'title');

  // Dialogs without a distro title (auth, profile) still start in their first input.
  delete nodes['#distroModalTitle'];
  showModalEl('authModal');
  assert.equal(focused, 'textarea');
});
