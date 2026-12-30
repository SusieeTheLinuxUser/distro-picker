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

test('Escape dismisses an open tooltip before closing the topmost modal', () => {
  const src = sliceBetween('// Close any open modal');
  const listeners = [];
  let tooltipVisible = true;
  let tooltipHidden = 0;
  const document = {
    addEventListener: (type, fn) => listeners.push(fn),
    getElementById: (id) => id === 'tooltip' ? { style: { display: tooltipVisible ? 'block' : 'none' } } : null,
    querySelectorAll: () => [{ id: 'distroModal' }]
  };
  const closed = [];
  const spies = CLOSERS.map(name => () => closed.push(name));
  const hideTooltip = () => { tooltipVisible = false; tooltipHidden++; };
  new Function('document', 'wrapFocusIndex', 'hideTooltip', ...CLOSERS, src)(document, () => -1, hideTooltip, ...spies);

  for (const fn of listeners) fn({ key: 'Escape', isComposing: false, keyCode: 27 });
  assert.equal(tooltipHidden, 1, 'first Escape should dismiss the open tooltip');
  assert.deepEqual(closed, [], 'first Escape should not close the modal while tooltip is open');

  for (const fn of listeners) fn({ key: 'Escape', isComposing: false, keyCode: 27 });
  assert.deepEqual(closed, ['closeModal'], 'second Escape should close the modal');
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

// Comment + dialog code run together against a fake page. Setting modalContent.innerHTML
// builds fresh comment controls, like the browser does.
function commentPage() {
  const src = sliceBetween('let distroModalRequest', '// Auth - Supabase');
  let els = {};
  const page = { focused: null, opened: 0, active: false, pending: [], inserted: [] };
  const control = (id) => ({ id, value: '', textContent: '', focus() { page.focused = this; } });
  const distroModal = {
    classList: { contains: () => page.active },
    querySelector: (sel) => els[sel.slice(1)] || null
  };
  const document = {
    get activeElement() { return page.focused; },
    contains: (el) => Object.values(els).includes(el),
    getElementById: (id) => id === 'distroModal' ? distroModal : id === 'modalContent' ? {
      set innerHTML(markup) {
        els = {};
        for (const [, elId] of markup.matchAll(/id="(\w+)"/g)) els[elId] = control(elId);
        els.distroModalTitle.textContent = 'Ubuntu';
      }
    } : els[id] || null
  };
  // Every request stays pending until the test answers it.
  const request = () => new Promise(resolve => page.pending.push(resolve));
  const read = { select: () => read, eq: () => read, order: () => read, limit: request };
  const supabaseClient = {
    from: () => ({
      select: () => read,
      insert: (row) => { page.inserted.push(row.body); return request(); },
      delete: () => ({ eq: () => ({ eq: request }) })
    })
  };
  const distro = {
    name: 'Ubuntu', description: '', base: 'debian', release: 'stable', difficulty: 'beginner',
    gpuSupport: [], tags: [], website: '', bootloader: 'GRUB'
  };
  const text = (s) => String(s);
  Object.assign(page, new Function(
    'document', 'supabaseClient', 'distros', 'currentUser', 'supabaseInitSettled', 'showModalEl',
    'hideModalEl', 'setupTooltips', 'capitalizeFirst', 'gpuLabel', 'escapeHtml', 'alert', 'confirm',
    src + '\nreturn { showDistroModal, submitComment, deleteComment, setUser: (u) => { currentUser = u; } };'
  )(
    document, supabaseClient, [distro], { id: 'u1', username: 'alice' }, true,
    () => { page.opened++; page.active = true; els.distroModalTitle.focus(); },
    () => { page.active = false; }, () => {}, text, text, text, () => {}, () => true
  ));
  page.el = (id) => els[id];
  page.answer = async (result) => {
    page.pending.shift()(result);
    await new Promise(setImmediate);
  };
  return page;
}

test('deleting an old comment keeps the comment being typed', async () => {
  const page = commentPage();
  page.showDistroModal('Ubuntu');
  await page.answer({ data: [] });
  page.el('commentInput').value = 'half-typed review';
  page.deleteComment('Ubuntu', 1);
  await page.answer({ error: null });
  assert.equal(page.el('commentInput').value, 'half-typed review', 'wiped while the comments reload');
  await page.answer({ data: [] });
  assert.equal(page.el('commentInput').value, 'half-typed review', 'wiped after the comments reloaded');
  assert.equal(page.opened, 1, 'a refresh must not re-open the dialog (it jumps to the title)');
});

test('posting a comment clears the sent text, keeps newer text and keeps focus on Post', async () => {
  const page = commentPage();
  page.showDistroModal('Ubuntu');
  await page.answer({ data: [] });
  page.el('commentInput').value = 'first';
  page.el('commentSubmit').focus();
  page.submitComment('Ubuntu');
  await page.answer({ error: null });
  assert.equal(page.el('commentInput').value, '');
  page.el('commentInput').value = 'second';
  await page.answer({ data: [] });
  assert.deepEqual(page.inserted, ['first']);
  assert.equal(page.el('commentInput').value, 'second');
  assert.equal(page.focused, page.el('commentSubmit'));
});

test('text posted while the comments were still loading does not stay in the box', async () => {
  const page = commentPage();
  page.showDistroModal('Ubuntu');
  page.el('commentInput').value = 'quick one';
  page.submitComment('Ubuntu');
  await page.answer({ data: [] }); // the first load repaints the dialog, draft included
  await page.answer({ error: null }); // then the post finishes
  await page.answer({ data: [] });
  assert.equal(page.el('commentInput').value, '');
});

test('a draft never carries over to another account signing in from another tab', async () => {
  const page = commentPage();
  page.showDistroModal('Ubuntu');
  await page.answer({ data: [] });
  page.el('commentInput').value = 'private draft of alice';
  page.setUser(null);
  page.showDistroModal('Ubuntu');
  assert.equal(page.el('commentInput'), undefined, 'the form must go away at once on sign-out');
  page.setUser({ id: 'u2', username: 'bob' });
  page.showDistroModal('Ubuntu');
  await page.answer({ data: [] });
  await page.answer({ data: [] });
  assert.equal(page.el('commentInput').value, '');
});

test('Save during an avatar upload is refused, and a failed upload can be retried', async () => {
  const src = sliceBetween('let avatarUploads', 'async function changePassword');
  const els = {};
  const document = { getElementById: (id) => (els[id] ||= { value: '', textContent: '', style: {} }) };
  els.profileUsername = { value: 'alice' };
  let finishUpload;
  const saved = [];
  const supabaseClient = {
    storage: { from: () => ({
      upload: () => new Promise(resolve => { finishUpload = resolve; }),
      getPublicUrl: () => ({ data: { publicUrl: 'https://x.test/avatar?width=128' } })
    }) },
    from: () => ({ update: (row) => { saved.push(row); return { eq: async () => ({ error: null }) }; } })
  };
  const errors = [];
  const { handleAvatarFileSelect, saveProfile } = new Function(
    'document', 'supabaseClient', 'currentUser', 'USERNAME_PATTERN', 'announceProfileError',
    'closeProfileModal', 'renderAuth', src + '\nreturn { handleAvatarFileSelect, saveProfile };'
  )(document, supabaseClient, { id: 'u1', username: 'alice' }, /^\w+$/, (m) => errors.push(m), () => {}, () => {});

  const input = { files: [{ type: 'image/png', size: 10 }], value: 'me.png' };
  let upload = handleAvatarFileSelect({ target: input });
  await saveProfile();
  assert.equal(saved.length, 0, 'saved the old avatar URL while the new picture was uploading');
  assert.match(errors[0], /still uploading/);

  finishUpload({ error: { message: 'offline' } });
  await upload;
  assert.equal(input.value, '', 'the same file must be selectable again after a failed upload');

  upload = handleAvatarFileSelect({ target: input });
  finishUpload({ error: null });
  await upload;
  await saveProfile();
  assert.equal(saved.length, 1);
  assert.match(saved[0].avatar_url, /^https:\/\/x\.test\/avatar\?width=128&cb=\d+$/);
});

test('an avatar upload that finishes after an account change does not fill the new profile form', async () => {
  const src = sliceBetween('let avatarUploads', 'async function changePassword');
  const els = {};
  const document = { getElementById: (id) => (els[id] ||= { value: '', textContent: '', style: {}, src: '' }) };
  let finishUpload;
  const supabaseClient = {
    storage: { from: () => ({
      upload: () => new Promise(resolve => { finishUpload = resolve; }),
      getPublicUrl: () => ({ data: { publicUrl: 'https://x.test/avatar?width=128' } })
    }) }
  };
  const api = new Function(
    'document', 'supabaseClient', 'USERNAME_PATTERN', 'announceProfileError',
    'closeProfileModal', 'renderAuth',
    'let currentUser = { id: "u1", username: "alice" };\n' + src +
      '\nreturn { handleAvatarFileSelect, setUser(u) { currentUser = u; } };'
  )(document, supabaseClient, /^\w+$/, () => {}, () => {}, () => {});

  const input = { files: [{ type: 'image/png', size: 10 }], value: 'me.png' };
  const upload = api.handleAvatarFileSelect({ target: input });
  api.setUser({ id: 'u2', username: 'bob' });
  els.profileAvatarUrl = { value: 'https://bob.test/avatar' };
  els.profileAvatarStatus = { textContent: '' };
  finishUpload({ error: null });
  await upload;
  assert.equal(els.profileAvatarUrl.value, 'https://bob.test/avatar');
  assert.equal(els.profileAvatarStatus.textContent, '');
});

test('closing Edit Profile clears the new-password field', () => {
  const src = sliceBetween('function closeProfileModal', '// Uploads still running');
  const password = { value: 'secret-password' };
  const document = { getElementById: (id) => id === 'profileNewPassword' ? password : null };
  const closeProfileModal = new Function('document', 'hideModalEl', src + '\nreturn closeProfileModal;')(document, () => {});
  closeProfileModal();
  assert.equal(password.value, '');
});
