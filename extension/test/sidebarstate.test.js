const test = require('node:test');
const assert = require('node:assert/strict');
const { createSidebarState, getThread, upsertReservation } = require('../lib/sidebarstate.js');

test('each account and thread retains its own view, drafts and cards', () => {
  const state = createSidebarState(true);
  assert.equal(state.open, true);
  assert.equal(state.hiddenByDialog, false);

  const a = getThread(state, 'account', 'a');
  a.view = 'form';
  a.form = { rawText: 'first draft' };
  a.cardUi.first = { confirmOpen: true };
  upsertReservation(a, { id: 'first' });

  const b = getThread(state, 'account', 'b');
  b.view = 'paste';
  b.paste = { text: 'second draft' };

  const otherAccount = getThread(state, 'other-account', 'a');
  assert.equal(otherAccount.view, 'list');
  assert.equal(otherAccount.form, null);
  assert.equal(otherAccount.detailId, null);
  assert.deepEqual(otherAccount.list, { status: 'idle', items: [], fetchedAt: null });
  assert.deepEqual(Object.keys(otherAccount.cardUi), []);
  assert.equal(getThread(state, 'account', 'a'), a);
  assert.equal(a.form.rawText, 'first draft');
  assert.equal(a.cardUi.first.confirmOpen, true);
  assert.deepEqual(a.list.items, [{ id: 'first' }]);
  assert.equal(getThread(state, 'account', 'b'), b);
  assert.equal(b.paste.text, 'second draft');
});

test('missing IDs create no state and separators inside IDs do not collide', () => {
  const state = createSidebarState(false);
  assert.equal(state.open, false);
  assert.equal(getThread(state, '', 'thread'), null);
  assert.equal(getThread(state, 'account', null), null);
  assert.equal(getThread(state, 'account', '  '), null);
  assert.deepEqual(Object.keys(state.threads), []);
  assert.notEqual(getThread(state, 'a|b', 'c'), getThread(state, 'a', 'b|c'));
});

test('the 51st thread evicts the oldest idle thread without a draft', () => {
  const state = createSidebarState(false);
  getThread(state, 'account', 'form').form = { rawText: 'draft' };
  getThread(state, 'account', 'paste').paste = { text: 'draft' };
  getThread(state, 'account', 'items').itemsEdit = { id: 'first' };
  getThread(state, 'account', 'query').list.status = 'loading';
  getThread(state, 'account', 'card').cardUi.first = { busy: true };
  getThread(state, 'account', 'bubble').pendingBubble = { text: 'draft' };
  const recentlyViewed = getThread(state, 'account', 'idle-0');
  for (let i = 1; i < 44; i++) getThread(state, 'account', 'idle-' + i);
  assert.equal(getThread(state, 'account', 'idle-0'), recentlyViewed);

  getThread(state, 'account', 'new');
  assert.equal(Object.keys(state.threads).length, 50);
  assert.equal(state.threads['account|idle-1'], undefined);
  for (const key of ['form', 'paste', 'items', 'query', 'card', 'bubble', 'idle-0', 'new']) {
    assert.ok(state.threads['account|' + key]);
  }
});

test('drafts survive beyond 50 threads and become eligible after clearing', () => {
  const state = createSidebarState(true);
  for (let i = 0; i < 51; i++) {
    getThread(state, 'account', String(i)).paste = { text: 'draft ' + i };
  }
  assert.equal(Object.keys(state.threads).length, 51);
  assert.equal(state.threads['account|0'].paste.text, 'draft 0');
  assert.equal(state.threads['account|50'].paste.text, 'draft 50');

  state.threads['account|0'].paste = null;
  state.threads['account|1'].paste = null;
  getThread(state, 'account', 'new');
  assert.equal(Object.keys(state.threads).length, 50);
  assert.equal(state.threads['account|0'], undefined);
  assert.equal(state.threads['account|1'], undefined);
});

test('upsert prepends a new reservation and replaces an existing ID in place', () => {
  const thread = getThread(createSidebarState(true), 'account', 'thread');
  upsertReservation(thread, { id: 'a', status: 'reviewing' });
  upsertReservation(thread, { id: 'b', status: 'reviewing' });
  upsertReservation(thread, { id: 'a', status: 'confirmed' });
  assert.deepEqual(thread.list.items, [
    { id: 'b', status: 'reviewing' },
    { id: 'a', status: 'confirmed' }
  ]);
});
